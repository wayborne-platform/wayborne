import {
  distanceBetween,
  isMetres,
  isMetresPerSecond,
  isPostedMph,
  type LocationProvider,
  type Position,
  type SpeedLimits,
  toPosition,
  unknownLimit,
} from "@/features/location";
import type { RouteSnapper } from "@/features/map";
import type { Cancel } from "@/lib/clock";
import type { DrivePoint, DriveTimeline } from "../../../fixtures/drives/drive";
import { type Playhead, sampleIndex } from "./playhead";

/** How far from a fixture place the replay geocoder still answers with its name. */
const placeRadiusMetres = 50;
/** The accuracy every replayed fix reports. */
const replayAccuracyMetres = 5;

/** A fixture point as a position. A point out of range is a broken fixture, so it throws. */
function positionOf({ latitude, longitude }: DrivePoint) {
  const position = toPosition(latitude, longitude);
  if (position === null)
    throw new Error(`The fixture point ${latitude}, ${longitude} is not a position.`);
  return position;
}

/**
 * What the replay's location does: play the drive's route, with fixes ending for good at
 * `stopsAtSecond` when it is set and posted limits from the fixture or none, or deliver no fixes
 * at all.
 */
export type LocationReplay =
  | { kind: "route"; stopsAtSecond: number | null; limits: "route" | "none" }
  | { kind: "none" };

/**
 * Posted limits from the drive's fixture: the limit of the stretch holding the route position
 * nearest the fix (the first of equally near ones), or unknown where the stretch has none. Answers
 * at once, with no network.
 */
function fixtureLimits(drive: DriveTimeline, positions: readonly Position[]): SpeedLimits {
  const stretches = (drive.postedLimits ?? []).map((stretch) => {
    if (stretch.mph !== null && !isPostedMph(stretch.mph))
      throw new Error(`The fixture limit ${stretch.mph} mph is not a posted limit.`);
    return stretch;
  });
  return {
    async limitAt({ position }) {
      let nearest = -1;
      let nearestMetres = Infinity;
      positions.forEach((candidate, index) => {
        const metres = distanceBetween(candidate, position);
        if (metres < nearestMetres) {
          nearest = index;
          nearestMetres = metres;
        }
      });
      const mph = stretches.find(
        ({ fromPosition, toPosition }) => nearest >= fromPosition && nearest <= toPosition,
      )?.mph;
      return mph !== undefined && mph !== null && isPostedMph(mph)
        ? { kind: "known", mph }
        : unknownLimit;
    },
  };
}

/**
 * Location for a replayed drive, always permitted. With a route it delivers the fix for each
 * sample as the playhead reaches it, the latest one at once when a watch starts, as the device's
 * first reading does. Fix k is at `positions[k]` with sample k's speed, and before the drive's
 * first second it is fix 0, as the telemetry's sample is (see `sampleIndex`). Its geocoder names a
 * position with the fixture place within 50 m, and nothing else, and its posted limits are the
 * fixture's (see `fixtureLimits`) or none, so no network is involved.
 */
export function createReplayLocation(
  drive: DriveTimeline,
  playhead: Playhead,
  replay: LocationReplay,
): LocationProvider {
  const route = drive.route;
  const positions = route?.positions.map(positionOf) ?? [];
  const places = (route?.places ?? []).map((place) => ({ ...place, position: positionOf(place) }));
  const end =
    replay.kind === "none" ? 0 : Math.min(positions.length, replay.stopsAtSecond ?? Infinity);
  const granted = async () => ({ status: "granted" }) as const;
  return {
    source: {
      // Its fixes run on the playhead's JS timers, which stop in the background.
      supportsBackground: false,
      readPermission: granted,
      requestPermission: granted,
      watch(clock, onFix): Cancel {
        let cancel: Cancel = () => {};
        /** Delivers the fix for sample `index`, then waits until the playhead reaches the next one. */
        const deliver = (index: number) => {
          const position = positions[index];
          const sample = drive.samples[index];
          if (index >= end || !position || !sample) return;
          const gpsSpeed = sample.speedKmh / 3.6;
          onFix({
            position,
            gpsSpeed: isMetresPerSecond(gpsSpeed) ? gpsSpeed : null,
            accuracy: isMetres(replayAccuracyMetres) ? replayAccuracyMetres : null,
            heading: null,
            at: clock.now(),
          });
          const nextAtMs = (index + 1) * drive.intervalMs;
          cancel = playhead.clock.after(nextAtMs - playhead.second() * 1000, () =>
            deliver(index + 1),
          );
        };
        deliver(sampleIndex(playhead.second(), drive.intervalMs));
        return () => cancel();
      },
    },
    placeNames: {
      nameOf: async (position: Position) =>
        places.find((place) => distanceBetween(place.position, position) <= placeRadiusMetres)
          ?.name ?? null,
    },
    speedLimits:
      replay.kind === "route" && replay.limits === "route"
        ? fixtureLimits(drive, positions)
        : { limitAt: async () => unknownLimit },
  };
}

/**
 * The trip map's route snapper for a replay: the drive's own route, as a matched route, from the
 * route position nearest the trace's first fix to the one nearest its last, so a drive whose
 * location stopped part way is not drawn past where it stopped. None for a drive without a route.
 * No network.
 */
export function createReplayRouteSnapper(drive: DriveTimeline): RouteSnapper {
  const route = drive.route?.positions.map(positionOf) ?? [];
  const nearest = (point: Position) =>
    route.reduce(
      (best, candidate, index) =>
        distanceBetween(candidate, point) < distanceBetween(route[best] ?? candidate, point)
          ? index
          : best,
      0,
    );
  return {
    async snap(trace) {
      const first = trace[0];
      const last = trace.at(-1);
      if (!first || !last) return null;
      const points = route.slice(nearest(first), nearest(last) + 1);
      return points.length >= 2 ? { kind: "snapped", source: "matched", points } : null;
    },
  };
}
