import { distanceBetween, type Position } from "@/features/location";
import type { DrivingSample } from "./scoreTrip";

/*
 * The trip's located safety events: per-type pins clustered as the legacy map clusters them, then
 * merged into combined markers. Unsafe turning and phone handling are not detected yet, so they
 * add no pins.
 */

/** Feet per metre (utils/geo.ts FEET_PER_METER). */
const feetPerMetre = 3.28084;

function feetBetween(first: Position, second: Position) {
  return distanceBetween(first, second) * feetPerMetre;
}

/** A located sample that tripped one event test. `size` is what the cluster compares and keeps the largest of. */
type Pin = { kind: "speeding" | "acceleration" | "braking"; position: Position; size: number };

/**
 * Builds clusters in input order, joining each pin to the first cluster whose newest member it can
 * join, and keeps each cluster's largest pin (the first of equals) (utils/eventClustering.ts
 * clusterEvents).
 */
function cluster(pins: readonly Pin[], canJoin: (pin: Pin, previous: Pin) => boolean) {
  const groups: { members: Pin[]; latest: Pin }[] = [];
  for (const pin of pins) {
    const group = groups.find(({ latest }) => canJoin(pin, latest));
    if (group) {
      group.members.push(pin);
      group.latest = pin;
    } else groups.push({ members: [pin], latest: pin });
  }
  return groups.map(({ members, latest }) =>
    members.reduce((kept, pin) => (pin.size > kept.size ? pin : kept), members[0] ?? latest),
  );
}

/** Each located sample's pin of one kind, when it trips that kind's test. */
function pinsOf(
  samples: readonly DrivingSample[],
  kind: Pin["kind"],
  sizeOf: (sample: DrivingSample) => number | null,
) {
  return samples.flatMap((sample): Pin[] => {
    const size = sizeOf(sample);
    return sample.position === null || size === null
      ? []
      : [{ kind, position: sample.position, size }];
  });
}

/**
 * Speeding pins: located samples over the limit by more than `threshold`, clustered within 50 ft
 * and 10 mph of the cluster's newest pin, keeping the fastest (services/speedingService.ts
 * getSpeedingPinsForTrip). Home's recent rows count these.
 */
function speedingPins(samples: readonly DrivingSample[], threshold: number) {
  const pins = pinsOf(samples, "speeding", ({ speed, speedLimit }) =>
    speedLimit !== null && speed - speedLimit > threshold ? speed : null,
  );
  return cluster(
    pins,
    (pin, previous) =>
      feetBetween(pin.position, previous.position) <= 50 &&
      Math.abs(pin.size - previous.size) <= 10,
  );
}

/**
 * The combined markers of a trip: speeding pins at `threshold`, harsh acceleration pins (above
 * `accelerationLimit` mph/s, clustered within 50 ft and 2 mph/s, services/accelerationService.ts)
 * and harsh braking pins (below `brakingLimit`, clustered on magnitude within 75 ft and 3 mph/s,
 * services/brakingService.ts), in that order. Each joins the first marker holding any pin within
 * 100 ft, except that braking and acceleration never share one
 * (services/combinedEventService.ts getCombinedEventPinsForTrip). Returns the speeding pin count
 * and each marker's kinds.
 */
export function locatedEvents(
  samples: readonly DrivingSample[],
  threshold: number,
  accelerationLimit: number,
  brakingLimit: number,
) {
  const speeding = speedingPins(samples, threshold);
  const acceleration = cluster(
    pinsOf(samples, "acceleration", ({ acceleration: value }) =>
      value !== null && value > accelerationLimit ? value : null,
    ),
    (pin, previous) =>
      feetBetween(pin.position, previous.position) <= 50 && Math.abs(pin.size - previous.size) <= 2,
  );
  const braking = cluster(
    pinsOf(samples, "braking", ({ acceleration: value }) =>
      value !== null && value < brakingLimit ? Math.abs(value) : null,
    ),
    (pin, previous) =>
      feetBetween(pin.position, previous.position) <= 75 && Math.abs(pin.size - previous.size) <= 3,
  );
  const markers: Pin[][] = [];
  for (const pin of [...speeding, ...acceleration, ...braking]) {
    const marker = markers.find(
      (members) =>
        !members.some(
          ({ kind }) =>
            (pin.kind === "braking" && kind === "acceleration") ||
            (pin.kind === "acceleration" && kind === "braking"),
        ) && members.some(({ position }) => feetBetween(pin.position, position) <= 100),
    );
    if (marker) marker.push(pin);
    else markers.push([pin]);
  }
  return {
    speedingPins: speeding.length,
    markers: markers.map((members) => members.map(({ kind }) => kind)),
  };
}
