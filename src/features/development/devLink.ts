import { startAdapterSession } from "@/features/adapter";
import { deviceLocation, replaceLocationProvider } from "@/features/location";
import { acceleratedClock, isClockTime } from "@/lib/clock";
import { type DriveName, drives } from "../../../fixtures/drives";
import type { DriveTimeline } from "../../../fixtures/drives/drive";
import { createPlayhead, type Playhead } from "./playhead";
import { createReplayLocation, type LocationReplay } from "./replayLocation";
import { createReplayTransport } from "./replayTransport";

/**
 * A replay a link asks for: the drive, where it plays, when the adapter drops, and its location:
 * replayed, or the phone's own with the device's posted limits.
 */
type Replay = {
  drive: DriveTimeline;
  playhead: Playhead;
  dropsAtSecond: number | null;
  location: LocationReplay | { kind: "device" };
};

/** The link path this file answers, after the scheme: `dev/scenario?<query>`. */
const devScenarioPath = /^(?:[a-z][a-z0-9+.-]*:\/\/)?\/?dev\/scenario\/?(?:\?(.*))?$/i;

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
 * needs the network), `limits=<route|none>` (default route: the fixture's posted limits along the
 * route; none: no limit is ever known; only with location=route), `clockFrom=<epoch ms>`, and
 * `clockAt=<local YYYY-MM-DDTHH:mm>`.
 * `connection-drops` loses the adapter for good at `faultAt`; `location-stops` delivers no fix
 * from `faultAt` on.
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
  const locationName = query.get("location") ?? "route";
  if (locationName !== "route" && locationName !== "none" && locationName !== "device")
    return {
      ok: false,
      problem: `location must be route, none or device. Got "${locationName}".`,
    };
  const limitsName = query.get("limits") ?? "route";
  if (limitsName !== "route" && limitsName !== "none")
    return { ok: false, problem: `limits must be route or none. Got "${limitsName}".` };
  if (query.has("limits") && locationName !== "route")
    return { ok: false, problem: "limits only applies to location=route." };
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
      dropsAtSecond: faultName === "connection-drops" ? faultAt : null,
      location:
        locationName === "route"
          ? {
              kind: "route",
              stopsAtSecond: faultName === "location-stops" ? faultAt : null,
              limits: limitsName,
            }
          : { kind: locationName },
    },
  };
}

/**
 * Handles a dev scenario link such as
 * `wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=1&start=30&fault=connection-drops&faultAt=45`:
 * replaces the phone's location with the replay's, starts the adapter session on a replay of that
 * drive, and returns "/live" to show it. Returns null for any other link. A malformed dev link
 * starts nothing and warns.
 */
export function openDevLink(url: string) {
  const match = devScenarioPath.exec(url);
  if (!match) return null;
  const parsed = parseQuery(new URLSearchParams(match[1] ?? ""));
  if (parsed.ok) {
    const { drive, playhead, dropsAtSecond, location } = parsed.replay;
    replaceLocationProvider(
      location.kind === "device" ? deviceLocation : createReplayLocation(drive, playhead, location),
    );
    startAdapterSession(createReplayTransport({ drive, playhead, dropsAtSecond }));
  } else console.warn(`Dev link ignored: ${parsed.problem}`);
  return "/live";
}
