import {
  distanceBetween,
  isMetres,
  isMetresPerSecond,
  type LocationProvider,
  type Position,
  toPosition,
} from "@/features/location";
import type { Cancel } from "@/lib/clock";
import type { DrivePoint, DriveTimeline } from "../../../fixtures/drives/drive";
import { type Playhead, sampleIndex } from "./playhead";

/** How far from a fixture place the replay geocoder still answers with its name. */
const placeRadiusMetres = 50;
/** The accuracy every replayed fix reports. */
const replayAccuracyMetres = 5;

function positionOf({ latitude, longitude }: DrivePoint) {
  const position = toPosition(latitude, longitude);
  if (position === null)
    throw new Error(`The fixture point ${latitude}, ${longitude} is not a position.`);
  return position;
}

/**
 * What the replay's location does: play the drive's route, with fixes ending for good at
 * `stopsAtSecond` when it is set, or deliver no fixes at all.
 */
export type LocationReplay = { kind: "route"; stopsAtSecond: number | null } | { kind: "none" };

/**
 * Location for a replayed drive, always permitted. With a route it delivers the fix for each
 * sample as the playhead reaches it, the latest one at once when a watch starts, as the device's
 * first reading does. Fix k is at `positions[k]` with sample k's speed, and before the drive's
 * first second it is fix 0, as the telemetry's sample is (see `sampleIndex`). Its geocoder names a position with the fixture place within 50 m, and
 * nothing else, so no network is involved.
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
  };
}
