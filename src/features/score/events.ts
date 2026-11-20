import { distanceBetween, type Position } from "@/features/location";
import type { ClockTime } from "@/lib/clock";
import type { DrivingSample, ScoringInput } from "./scoreTrip";
import type { TurningForce } from "./units";

/**
 * Above this turning force a turn is unsafe (utils/safetyEvents.ts DEFAULT_UNSAFE_TURNING_G_FORCE).
 * Preserved oddity: compared with the raw m/s² reading, though the legacy code calls it 4 g.
 */
const unsafeTurningThreshold = 4;

/**
 * The unsafe-turning test, strictly above the threshold (safetyEvents.ts isUnsafeTurningLog). The
 * recorder checks each motion reading with it; scoring checks samples and records.
 */
export function isUnsafeTurning(force: TurningForce) {
  return force > unsafeTurningThreshold;
}

/*
 * The trip's located safety events: per-type pins clustered as the legacy map clusters them, then
 * merged into combined markers (services/combinedEventService.ts and the per-type services).
 */

/** Feet per metre (utils/geo.ts FEET_PER_METER). */
const feetPerMetre = 3.28084;

function feetBetween(first: Position, second: Position) {
  return distanceBetween(first, second) * feetPerMetre;
}

/** The kinds of pin, in the order the combined markers take them in. */
type PinKind = "speeding" | "acceleration" | "braking" | "unsafeTurning" | "distraction";

/** A pin on the trip. `size` is what a cluster compares and keeps the largest of. */
type Pin = { kind: PinKind; position: Position; size: number };

/**
 * One combined marker: the kinds of its pins in order, and the kind it is drawn as: distraction,
 * then speeding, then unsafe turning, then braking, else its first pin's
 * (combinedEventService.ts getPrimaryEvent).
 */
export type Marker = { kinds: readonly PinKind[]; primary: PinKind };

/** The located-sample anchor a positionless event is placed on (utils/locatedLogs.ts LocatedLog). */
type Anchor = { position: Position; at: ClockTime };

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
  kind: PinKind,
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
 * Every located sample as an anchor, dated by when its position was measured, else when it was
 * taken, oldest first (utils/locatedLogs.ts collectLocatedLogs).
 */
function anchorsOf(samples: readonly DrivingSample[]): readonly Anchor[] {
  return samples
    .flatMap(({ position, fixAt, at }) =>
      position === null ? [] : [{ position, at: fixAt ?? at }],
    )
    .sort((left, right) => left.at - right.at);
}

/**
 * The anchor nearest `at` in time, the earlier of two equally near, or null when it is more than
 * `windowMs` away (utils/locatedLogs.ts findNearestLocatedLog).
 */
function nearestAnchor(anchors: readonly Anchor[], at: ClockTime, windowMs: number) {
  const after = anchors.findIndex((anchor) => anchor.at >= at);
  const low = after === -1 ? anchors.length : after;
  const candidates = [low > 0 ? anchors[low - 1] : undefined, anchors[low]].filter(
    (anchor) => anchor !== undefined,
  );
  const nearest = candidates.reduce<Anchor | null>(
    (current, candidate) =>
      current === null || Math.abs(candidate.at - at) < Math.abs(current.at - at)
        ? candidate
        : current,
    null,
  );
  return nearest !== null && Math.abs(nearest.at - at) <= windowMs ? nearest : null;
}

/**
 * Unsafe-turning pins: every located sample whose motion snapshot tests unsafe, then every
 * unsafe-turning record placed on the located sample nearest in time within 2 s (dropped without
 * one), clustered within 30 ft of the cluster's newest pin, keeping the strongest
 * (services/unsafeTurningService.ts getUnsafeTurningPinsForTrip).
 */
function turningPins(
  samples: readonly DrivingSample[],
  input: ScoringInput,
  anchors: readonly Anchor[],
) {
  const fromSamples = pinsOf(samples, "unsafeTurning", ({ turning }) =>
    turning !== null && isUnsafeTurning(turning) ? turning : null,
  );
  const fromRecords = input.turns.flatMap(({ at, force }): Pin[] => {
    if (!isUnsafeTurning(force)) return [];
    const anchor = nearestAnchor(anchors, at, 2_000);
    return anchor ? [{ kind: "unsafeTurning", position: anchor.position, size: force }] : [];
  });
  return cluster(
    [...fromSamples, ...fromRecords],
    (pin, previous) => feetBetween(pin.position, previous.position) <= 30,
  );
}

/**
 * Phone-handling pins, every event scored or not: at the event's own fix, else on the located
 * sample nearest in time within 15 s, else none. Never clustered
 * (services/distractionPinService.ts getDistractionPinsForTrip).
 */
function distractionPins(input: ScoringInput, anchors: readonly Anchor[]) {
  return input.phoneEvents.flatMap(({ at, position }): Pin[] => {
    const placed = position ?? nearestAnchor(anchors, at, 15_000)?.position ?? null;
    return placed === null ? [] : [{ kind: "distraction", position: placed, size: 0 }];
  });
}

/** The kind a marker is drawn as (combinedEventService.ts getPrimaryEvent). */
function primaryOf(kinds: readonly PinKind[], first: PinKind): PinKind {
  const ranked = (["distraction", "speeding", "unsafeTurning", "braking"] as const).find((kind) =>
    kinds.includes(kind),
  );
  return ranked ?? first;
}

/**
 * The combined markers of a trip: speeding pins (over the limit by more than `speedingMph`,
 * clustered within 50 ft and 10 mph, services/speedingService.ts), harsh acceleration pins (above
 * `accelerationMphPerSec`, within 50 ft and 2 mph/s, services/accelerationService.ts), harsh
 * braking pins (below `brakingMphPerSec`, on magnitude within 75 ft and 3 mph/s,
 * services/brakingService.ts), unsafe-turning pins and phone-handling pins, in that order. Each
 * joins the first marker holding any pin within 100 ft, except that braking and acceleration
 * never share one (services/combinedEventService.ts getCombinedEventPinsForTrip). Returns the
 * speeding pin count, which Home's recent rows show, and the markers.
 */
export function locatedEvents(
  samples: readonly DrivingSample[],
  input: ScoringInput,
  limits: { speedingMph: number; accelerationMphPerSec: number; brakingMphPerSec: number },
) {
  const anchors = anchorsOf(samples);
  const speeding = cluster(
    pinsOf(samples, "speeding", ({ speed, speedLimit }) =>
      speedLimit !== null && speed - speedLimit > limits.speedingMph ? speed : null,
    ),
    (pin, previous) =>
      feetBetween(pin.position, previous.position) <= 50 &&
      Math.abs(pin.size - previous.size) <= 10,
  );
  const acceleration = cluster(
    pinsOf(samples, "acceleration", ({ acceleration: value }) =>
      value !== null && value > limits.accelerationMphPerSec ? value : null,
    ),
    (pin, previous) =>
      feetBetween(pin.position, previous.position) <= 50 && Math.abs(pin.size - previous.size) <= 2,
  );
  const braking = cluster(
    pinsOf(samples, "braking", ({ acceleration: value }) =>
      value !== null && value < limits.brakingMphPerSec ? Math.abs(value) : null,
    ),
    (pin, previous) =>
      feetBetween(pin.position, previous.position) <= 75 && Math.abs(pin.size - previous.size) <= 3,
  );
  const groups: Pin[][] = [];
  for (const pin of [
    ...speeding,
    ...acceleration,
    ...braking,
    ...turningPins(samples, input, anchors),
    ...distractionPins(input, anchors),
  ]) {
    const group = groups.find(
      (members) =>
        !members.some(
          ({ kind }) =>
            (pin.kind === "braking" && kind === "acceleration") ||
            (pin.kind === "acceleration" && kind === "braking"),
        ) && members.some(({ position }) => feetBetween(pin.position, position) <= 100),
    );
    if (group) group.push(pin);
    else groups.push([pin]);
  }
  return {
    speedingPins: speeding.length,
    markers: groups.flatMap((members): Marker[] => {
      const kinds = members.map(({ kind }) => kind);
      return kinds[0] === undefined ? [] : [{ kinds, primary: primaryOf(kinds, kinds[0]) }];
    }),
  };
}
