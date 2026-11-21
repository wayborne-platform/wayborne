import { distanceBetween, type Position, toPosition } from "@/features/location";
import type { ClockTime } from "@/lib/clock";
import type { DrivingSample, PhoneEventKind, ScoringInput } from "./scoreTrip";
import type { Mph, MphPerSecond, TurningForce } from "./units";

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

/**
 * One located event with what its map callout shows (types/events.ts): a speeding sample's speed
 * and limit, a harsh acceleration's or braking's rate (braking as a magnitude) and the speed, an
 * unsafe turn's force and threshold with the speed of its sample (null when none was recorded),
 * or a phone-handling event's kind, with the speed and `nearest` true when it was placed on the
 * nearest located sample (null speed when it carried its own fix).
 */
export type MarkerEvent =
  | { kind: "speeding"; speed: Mph; limit: Mph }
  | { kind: "acceleration"; rate: MphPerSecond; speed: Mph }
  | { kind: "braking"; rate: number; speed: Mph }
  | { kind: "unsafeTurning"; force: TurningForce; threshold: number; speed: Mph | null }
  | { kind: "distraction"; reason: PhoneEventKind; speed: Mph | null; nearest: boolean };

/** The kinds of pin, in the order the combined markers take them in. */
type PinKind = MarkerEvent["kind"];

/** A pin on the trip. `size` is what a cluster compares and keeps the largest of. */
type Pin = { event: MarkerEvent; position: Position; size: number };

/**
 * One combined marker: the kinds of its pins in order, the kind it is drawn as (distraction, then
 * speeding, then unsafe turning, then braking, else its first pin's, combinedEventService.ts
 * getPrimaryEvent), where it is drawn (the mean of its pins' positions), and its events in order.
 * The trip map draws one pin per marker.
 */
export type Marker = {
  kinds: readonly PinKind[];
  primary: PinKind;
  position: Position;
  events: readonly MarkerEvent[];
};

/** The located-sample anchor a positionless event is placed on (utils/locatedLogs.ts LocatedLog). */
type Anchor = { position: Position; at: ClockTime; speed: Mph };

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

/** Each located sample's pin, when `eventOf` finds one in it. */
function pinsOf(
  samples: readonly DrivingSample[],
  eventOf: (sample: DrivingSample) => { event: MarkerEvent; size: number } | null,
) {
  return samples.flatMap((sample): Pin[] => {
    const found = sample.position === null ? null : eventOf(sample);
    return sample.position === null || found === null
      ? []
      : [{ ...found, position: sample.position }];
  });
}

/**
 * Every located sample as an anchor, dated by when its position was measured, else when it was
 * taken, oldest first (utils/locatedLogs.ts collectLocatedLogs).
 */
function anchorsOf(samples: readonly DrivingSample[]): readonly Anchor[] {
  return samples
    .flatMap(({ position, fixAt, at, speed }) =>
      position === null ? [] : [{ position, at: fixAt ?? at, speed }],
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

/** An unsafe turn's pin event and cluster size. */
function turnEvent(force: TurningForce, speed: Mph | null) {
  return {
    event: { kind: "unsafeTurning", force, threshold: unsafeTurningThreshold, speed },
    size: force,
  } satisfies { event: MarkerEvent; size: number };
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
  const fromSamples = pinsOf(samples, ({ turning, speed }) =>
    turning !== null && isUnsafeTurning(turning) ? turnEvent(turning, speed) : null,
  );
  const fromRecords = input.turns.flatMap(({ at, force }): Pin[] => {
    if (!isUnsafeTurning(force)) return [];
    const anchor = nearestAnchor(anchors, at, 2_000);
    return anchor ? [{ ...turnEvent(force, anchor.speed), position: anchor.position }] : [];
  });
  return cluster(
    [...fromSamples, ...fromRecords],
    (pin, previous) => feetBetween(pin.position, previous.position) <= 30,
  );
}

/**
 * Phone-handling pins, every event scored or not: at the event's own fix, else on the located
 * sample nearest in time within 15 s with that sample's speed, else none. Never clustered
 * (services/distractionPinService.ts getDistractionPinsForTrip).
 */
function distractionPins(input: ScoringInput, anchors: readonly Anchor[]) {
  return input.phoneEvents.flatMap(({ at, kind, position }): Pin[] => {
    if (position !== null)
      return [
        {
          event: { kind: "distraction", reason: kind, speed: null, nearest: false },
          position,
          size: 0,
        },
      ];
    const anchor = nearestAnchor(anchors, at, 15_000);
    return anchor
      ? [
          {
            event: { kind: "distraction", reason: kind, speed: anchor.speed, nearest: true },
            position: anchor.position,
            size: 0,
          },
        ]
      : [];
  });
}

/** The kind a marker is drawn as (combinedEventService.ts getPrimaryEvent). */
function primaryOf(kinds: readonly PinKind[], first: PinKind): PinKind {
  const ranked = (["distraction", "speeding", "unsafeTurning", "braking"] as const).find((kind) =>
    kinds.includes(kind),
  );
  return ranked ?? first;
}

/** Where a marker is drawn: the mean latitude and longitude of its pins (combinedEventService.ts). */
function meanPosition(first: Pin, members: readonly Pin[]) {
  const mean = (pick: (position: Position) => number) =>
    members.reduce((sum, { position }) => sum + pick(position), 0) / members.length;
  return (
    toPosition(
      mean(({ latitude }) => latitude),
      mean(({ longitude }) => longitude),
    ) ?? first.position
  );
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
    pinsOf(samples, ({ speed, speedLimit }) =>
      speedLimit !== null && speed - speedLimit > limits.speedingMph
        ? { event: { kind: "speeding", speed, limit: speedLimit }, size: speed }
        : null,
    ),
    (pin, previous) =>
      feetBetween(pin.position, previous.position) <= 50 &&
      Math.abs(pin.size - previous.size) <= 10,
  );
  const acceleration = cluster(
    pinsOf(samples, ({ acceleration: rate, speed }) =>
      rate !== null && rate > limits.accelerationMphPerSec
        ? { event: { kind: "acceleration", rate, speed }, size: rate }
        : null,
    ),
    (pin, previous) =>
      feetBetween(pin.position, previous.position) <= 50 && Math.abs(pin.size - previous.size) <= 2,
  );
  const braking = cluster(
    pinsOf(samples, ({ acceleration: rate, speed }) =>
      rate !== null && rate < limits.brakingMphPerSec
        ? { event: { kind: "braking", rate: Math.abs(rate), speed }, size: Math.abs(rate) }
        : null,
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
          ({ event }) =>
            (pin.event.kind === "braking" && event.kind === "acceleration") ||
            (pin.event.kind === "acceleration" && event.kind === "braking"),
        ) && members.some(({ position }) => feetBetween(pin.position, position) <= 100),
    );
    if (group) group.push(pin);
    else groups.push([pin]);
  }
  return {
    speedingPins: speeding.length,
    markers: groups.flatMap((members): Marker[] => {
      const [first] = members;
      if (first === undefined) return [];
      const kinds = members.map(({ event }) => event.kind);
      return [
        {
          kinds,
          primary: primaryOf(kinds, first.event.kind),
          position: meanPosition(first, members),
          events: members.map(({ event }) => event),
        },
      ];
    }),
  };
}
