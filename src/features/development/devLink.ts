import { Alert } from "react-native";
import {
  connectAdapter,
  replaceCentral,
  type SensorScan,
  scanSensorSupport,
} from "@/features/adapter";
import { replaceActivityHost } from "@/features/liveActivity";
import { deviceLocation, replaceLocationProvider, unknownLimit } from "@/features/location";
import { osrmRouteSnapper, replaceRouteSnapper } from "@/features/map";
import {
  deviceLifecycle,
  deviceMotion,
  replaceAppLifecycle,
  replaceMotionSource,
} from "@/features/phone";
import { completeCarSetup, completeOnboarding } from "@/features/setup";
import { acceleratedClock, isClockTime } from "@/lib/clock";
import { type DriveName, drives } from "../../../fixtures/drives";
import type { DriveTimeline } from "../../../fixtures/drives/drive";
import { createPlayhead, type Playhead } from "./playhead";
import {
  createReplayLocation,
  createReplayRouteSnapper,
  type LocationReplay,
} from "./replayLocation";
import { createReplayLifecycle, createReplayMotion, noMotion } from "./replayPhone";
import { type CarCodesName, carCodes } from "./replayTransport";
import { type StandInStarts, standInActivityHost } from "./standInActivity";
import { createStandInCentral, type StandInBehaviour, standInAdapter } from "./standInCentral";
import { generateArchiveFromLink, replaceExchangeFromLink } from "./tripFiles";

/**
 * A replay a link asks for: the drive, where it plays, when the adapter is out of reach, its
 * location (replayed, or the phone's own with the device's posted limits), its motion (none, the
 * drive's, or the phone's own sensor), its app lifecycle (none, a script of the drive's, or the
 * phone's own), what the stand-in radio does, and whether the link picks the adapter as a driver
 * would.
 */
type Replay = {
  drive: DriveTimeline;
  playhead: Playhead;
  away: { from: number; until: number } | null;
  codes: CarCodesName;
  location: LocationReplay | { kind: "device"; limits: "route" | "none" };
  motion: "none" | "drive" | "device";
  phone: { kind: "script"; name: string | null } | { kind: "device" };
  central: StandInBehaviour;
  pick: boolean;
  activity: StandInStarts | "device";
};

const behaviours = ["adapter", "nothing", "bluetooth-off", "permission-refused"] as const;

function isBehaviour(name: string): name is StandInBehaviour {
  return behaviours.some((behaviour) => behaviour === name);
}

function isCarCodesName(name: string): name is CarCodesName {
  return Object.hasOwn(carCodes, name);
}

/** The link path this file answers, after the scheme: `dev/scenario?<query>`. */
const devScenarioPath = /^(?:[a-z][a-z0-9+.-]*:\/\/)?\/?dev\/scenario\/?(?:\?(.*))?$/i;
/** The trip file links: `dev/exchange?<query>` and `dev/generate-archive?<query>` (see tripFiles.ts). */
const devFilesPath =
  /^(?:[a-z][a-z0-9+.-]*:\/\/)?\/?dev\/(exchange|generate-archive)\/?(?:\?(.*))?$/i;
/** The link that runs the sensor support scan: `dev/sensor-scan`. */
const devSensorScanPath = /^(?:[a-z][a-z0-9+.-]*:\/\/)?\/?dev\/sensor-scan\/?$/i;
/** The link that finishes first run as a driver would have: `dev/first-run-done`. */
const devFirstRunDonePath = /^(?:[a-z][a-z0-9+.-]*:\/\/)?\/?dev\/first-run-done\/?$/i;

type Parsed = { ok: true; replay: Replay } | { ok: false; problem: string };

function isDriveName(name: string): name is DriveName {
  return Object.hasOwn(drives, name);
}

/** Reads a non-negative number parameter, or the fallback when it is absent. Null when it is not a number. */
function numberParam(query: URLSearchParams, key: string, fallback: number) {
  const text = query.get(key);
  if (text === null) return fallback;
  const value = Number(text);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

/**
 * Reads `clockAt=YYYY-MM-DDTHH:mm` as that moment in the phone's own timezone, so a link pins a
 * local weekday and hour whatever zone the device is in. Undefined when absent, null when malformed.
 */
function localTimeParam(query: URLSearchParams) {
  const text = query.get("clockAt");
  if (text === null) return undefined;
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(text);
  if (!parts) return null;
  const [year = Number.NaN, month = Number.NaN, day, hour, minute] = parts.slice(1).map(Number);
  const at = new Date(year, month - 1, day, hour, minute).getTime();
  return Number.isFinite(at) ? at : null;
}

/**
 * Parses the query of a dev scenario link:
 * `drive=<name>` (required), `speed=<times real time>` (default 1), `start=<drive second>`
 * (default 0), `fault=<connection-drops|location-stops>&faultAt=<drive second>`,
 * `location=<route|none|device>` (default route: the phone follows the drive's route; none: it
 * never gets a fix; device: the phone's own location, place names and Valhalla limits, which
 * needs the network, and the only one background location updates can deliver),
 * `limits=<route|none>` (default route: the fixture's posted limits along the route, or Valhalla's
 * with location=device; none: no limit is ever known), `clockFrom=<epoch ms>`, and
 * `clockAt=<local YYYY-MM-DDTHH:mm>`.
 * `connection-drops` takes the adapter out of reach at `faultAt`, for good or until
 * `backAt=<drive second>`; `location-stops` delivers no fix from `faultAt` on.
 * `central=<adapter|nothing|bluetooth-off|permission-refused>` (default adapter) is what the
 * stand-in radio does, and `pick=<adapter|none>` (default adapter) whether the link connects its
 * adapter as a driver's pick would; with none, the driver uses the pairing sheet, or a saved
 * adapter reconnects by itself.
 * `codes=<none|one|several|unlisted|silent>` (default none) is what the car's computer holds for
 * the check-engine reads; see `carCodes` in replayTransport.ts.
 * `activity=<allowed|refused|device>` (default allowed) is how the stand-in Live Activity host
 * answers a start: refused answers as iOS does with Live Activities turned off (see
 * standInActivity.ts). device keeps the host in place, which is the platform's own (the real Live
 * Activity on iOS) unless an earlier link of this run put the stand-in there.
 * `motion=<none|drive|device>` (default none: the sensor never reads, so no sample carries motion)
 * is what the phone's motion sensor reads: the drive's motion timeline, or the phone's own sensor.
 * `phone=<none|device|script name>` (default none: no lifecycle change) is this app's lifecycle:
 * the phone's own, or one of the drive's lifecycle scripts such as `left-while-moving`.
 * Without `clockFrom` the drive starts at `start` when the adapter connects. With it, the sped-up
 * clock reads `clockFrom` at wall time `clockFrom` and the drive is at `start` then, so links with
 * the same `speed`, `start` and `clockFrom` replay one drive on one timeline, even across an app
 * relaunch: a second link finds the car where it has got to.
 * `clockAt` sets what the sped-up clock reads when the link opens (or at `clockFrom`), such as a
 * weekday morning for a time-of-day score. The drive still starts when the adapter connects.
 */
function parseQuery(query: URLSearchParams): Parsed {
  const name = query.get("drive") ?? "";
  if (!isDriveName(name))
    return {
      ok: false,
      problem: `drive must be one of ${Object.keys(drives).join(", ")}. Got "${name}".`,
    };
  const speed = numberParam(query, "speed", 1);
  const startSecond = numberParam(query, "start", 0);
  const clockFrom = numberParam(query, "clockFrom", Date.now());
  const clockAt = localTimeParam(query);
  if (speed === null || speed === 0 || startSecond === null || clockFrom === null)
    return {
      ok: false,
      problem: "speed must be a positive number, and start and clockFrom numbers >= 0.",
    };
  if (clockAt === null)
    return { ok: false, problem: "clockAt must be a local time such as 2026-11-11T10:00." };
  const reading = clockAt ?? clockFrom;
  const faultName = query.get("fault");
  const faultAt = numberParam(query, "faultAt", -1);
  if (faultName !== null && faultName !== "connection-drops" && faultName !== "location-stops")
    return {
      ok: false,
      problem: `fault must be connection-drops or location-stops. Got "${faultName}".`,
    };
  if (faultName !== null && (faultAt === null || faultAt < 0))
    return { ok: false, problem: `fault=${faultName} needs faultAt=<drive second>.` };
  const backAt = numberParam(query, "backAt", Infinity);
  if (
    backAt === null ||
    (query.has("backAt") && (faultName !== "connection-drops" || backAt <= (faultAt ?? 0)))
  )
    return {
      ok: false,
      problem: "backAt needs fault=connection-drops and a drive second after faultAt.",
    };
  const centralName = query.get("central") ?? "adapter";
  if (!isBehaviour(centralName))
    return {
      ok: false,
      problem: `central must be one of ${behaviours.join(", ")}. Got "${centralName}".`,
    };
  const pickName = query.get("pick") ?? "adapter";
  if (pickName !== "adapter" && pickName !== "none")
    return { ok: false, problem: `pick must be adapter or none. Got "${pickName}".` };
  const locationName = query.get("location") ?? "route";
  if (locationName !== "route" && locationName !== "none" && locationName !== "device")
    return {
      ok: false,
      problem: `location must be route, none or device. Got "${locationName}".`,
    };
  const codesName = query.get("codes") ?? "none";
  if (!isCarCodesName(codesName))
    return {
      ok: false,
      problem: `codes must be one of ${Object.keys(carCodes).join(", ")}. Got "${codesName}".`,
    };
  const limitsName = query.get("limits") ?? "route";
  if (limitsName !== "route" && limitsName !== "none")
    return { ok: false, problem: `limits must be route or none. Got "${limitsName}".` };
  if (query.has("limits") && locationName === "none")
    return { ok: false, problem: "limits does not apply to location=none." };
  const motionName = query.get("motion") ?? "none";
  if (motionName !== "none" && motionName !== "drive" && motionName !== "device")
    return { ok: false, problem: `motion must be none, drive or device. Got "${motionName}".` };
  const phoneName = query.get("phone") ?? "none";
  const scripts = Object.keys(drives[name].timeline.lifecycle ?? {});
  if (phoneName !== "none" && phoneName !== "device" && !scripts.includes(phoneName))
    return {
      ok: false,
      problem: `phone must be none, device or one of ${scripts.join(", ")}. Got "${phoneName}".`,
    };
  const activityName = query.get("activity") ?? "allowed";
  if (activityName !== "allowed" && activityName !== "refused" && activityName !== "device")
    return {
      ok: false,
      problem: `activity must be allowed, refused or device. Got "${activityName}".`,
    };
  const clock = acceleratedClock(speed, clockFrom, reading);
  return {
    ok: true,
    replay: {
      drive: drives[name].timeline,
      playhead: createPlayhead(
        clock,
        startSecond,
        query.has("clockFrom") && isClockTime(reading) ? reading : null,
      ),
      away:
        faultName === "connection-drops" && faultAt !== null
          ? { from: faultAt, until: backAt }
          : null,
      codes: codesName,
      motion: motionName,
      phone:
        phoneName === "device"
          ? { kind: "device" }
          : { kind: "script", name: phoneName === "none" ? null : phoneName },
      central: centralName,
      pick: pickName === "adapter",
      activity: activityName,
      location:
        locationName === "route"
          ? {
              kind: "route",
              stopsAtSecond: faultName === "location-stops" ? faultAt : null,
              limits: limitsName,
            }
          : locationName === "device"
            ? { kind: "device", limits: limitsName }
            : { kind: "none" },
    },
  };
}

/** A sensor scan's result as one line for the dev link's alert, which a scenario reads. */
function describeScan(scan: SensorScan) {
  if (!scan.ok)
    return scan.failure.reason === "not-connected"
      ? "Not connected."
      : `Failed: ${scan.failure.error.kind} after ${scan.failure.error.command}.`;
  const { count, speed, rpm, throttle } = scan.sensors;
  const yes = (supported: boolean) => (supported ? "yes" : "no");
  return `${count} supported. Speed ${yes(speed)}, RPM ${yes(rpm)}, throttle ${yes(throttle)}.`;
}

/**
 * Handles `wayborne-redo-dev://dev/first-run-done`: accepts onboarding and finishes the first-run
 * car setup through the same actions the two screens use, so the launch gate opens the tabs; the
 * scenario runner sends it before every scenario that does not test first run. Handles the trip
 * file links `dev/exchange` and `dev/generate-archive` (see tripFiles.ts), which open Settings. Handles `wayborne-redo-dev://dev/sensor-scan`: runs the sensor support scan on the session now
 * and shows its result in an alert titled "Sensor scan", over Live. And handles a dev scenario
 * link such as
 * `wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=1&start=30&fault=connection-drops&faultAt=45`:
 * replaces the phone's location with the replay's (and the trip map's route snapping with the
 * drive's own route, unless `location=device`) and the Bluetooth central with a stand-in whose
 * adapter plays that drive, and the Live Activity host with the stand-in that logs every call
 * (standInActivity.ts) unless `activity=device`, picks that adapter as a driver would (unless `pick=none`), and
 * returns "/live" to show it. Returns null for any other link. A malformed dev link starts
 * nothing and warns. The app must already be running: the adapter session starts with the root
 * layout, and a pick before then is dropped.
 */
export function openDevLink(url: string) {
  if (devFirstRunDonePath.test(url)) {
    completeOnboarding();
    completeCarSetup();
    return "/";
  }
  const files = devFilesPath.exec(url);
  if (files) {
    const query = new URLSearchParams(files[2] ?? "");
    if (files[1] === "exchange") replaceExchangeFromLink(query);
    else void generateArchiveFromLink(query);
    return "/settings";
  }
  if (devSensorScanPath.test(url)) {
    void scanSensorSupport().then((scan) => Alert.alert("Sensor scan", describeScan(scan)));
    return "/live";
  }
  const match = devScenarioPath.exec(url);
  if (!match) return null;
  const parsed = parseQuery(new URLSearchParams(match[1] ?? ""));
  if (parsed.ok) {
    const { drive, playhead, away, codes, location, motion, phone, central, pick, activity } =
      parsed.replay;
    replaceLocationProvider(
      location.kind === "device"
        ? location.limits === "none"
          ? { ...deviceLocation, speedLimits: { limitAt: async () => unknownLimit } }
          : deviceLocation
        : createReplayLocation(drive, playhead, location),
    );
    // The trip map snaps a replayed route to the fixture's own, so scenarios send nothing to OSRM.
    replaceRouteSnapper(
      location.kind === "device" ? osrmRouteSnapper : createReplayRouteSnapper(drive),
    );
    replaceMotionSource(
      motion === "device"
        ? deviceMotion
        : motion === "drive"
          ? createReplayMotion(drive.motion ?? [], playhead)
          : noMotion,
    );
    replaceAppLifecycle(
      phone.kind === "device"
        ? deviceLifecycle
        : createReplayLifecycle(drive, playhead, phone.name),
    );
    replaceCentral(createStandInCentral({ drive, playhead, away, codes }, central));
    if (activity !== "device") replaceActivityHost(standInActivityHost(activity));
    if (pick) void connectAdapter(standInAdapter);
  } else console.warn(`Dev link ignored: ${parsed.problem}`);
  return "/live";
}
