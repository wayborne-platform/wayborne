import type { Position } from "@/features/location";
import type { ClockTime } from "@/lib/clock";
import { isUnsafeTurning, locatedEvents, type Marker } from "./events";
import { type CoachingTip, coachingFor, type HabitReport, habitsFor } from "./habits";
import {
  type Band,
  bandOf,
  type Mph,
  type MphPerSecond,
  type Score,
  toMph,
  toMphPerSecond,
  toScore,
  type TurningForce,
} from "./units";

/*
 * The legacy trip score, ported formula by formula. Each function names the legacy owner it came
 * from (wayborne-mobile src/). Constants, rounding, clamps and known oddities are kept as they are
 * so scores can be compared with the legacy app on the same drive. Pure: no storage, no clock.
 */

/**
 * Bump whenever any formula, constant or input here changes. Stored scores carry the version
 * they were computed with and are recomputed when it differs (legacy
 * SAFETY_SCORE_CALCULATION_VERSION in types/scoring.ts).
 */
export const scoreFormulaVersion = 3;

/** How far over the posted limit counts as speeding until the driver changes it in Settings (constants/scoring.ts DEFAULT_SPEEDING_THRESHOLD_MPH). */
export const defaultSpeedingThreshold = toMph(5);

/**
 * A speeding threshold as Settings sets it: whole mph from 0 up, with no maximum, as the legacy
 * stepper allowed (SettingsMenu.tsx). Null for any other number. Storage parses the stored
 * threshold through it, and the stepper checks each value it sets.
 */
export function toSpeedingThreshold(value: number): Mph | null {
  return Number.isSafeInteger(value) && value >= 0 ? toMph(value) : null;
}

/** Per-sample event thresholds (utils/safetyEvents.ts DEFAULT_SAFETY_EVENT_THRESHOLDS). */
export const eventThresholds = {
  speedingMph: 5,
  accelerationMphPerSec: 6,
  brakingMphPerSec: -8,
} as const;

/** Rules shared by the score and its deductions (constants/scoring.ts SAFETY_SCORE_RISK_RULES). */
export const riskRules = {
  highSpeedThresholdMph: 80,
  nightStartHour: 23,
  nightEndHour: 5,
  morningRushStartHour: 7,
  morningRushEndHour: 9,
  eveningRushStartHour: 16,
  eveningRushEndHour: 18,
  rushHourRiskWeight: 0.35,
} as const;

/** One recorded reading, as scoring needs it. */
export type ScoringSample = {
  at: ClockTime;
  /** Vehicle speed from the OBD adapter. */
  speed: Mph;
  /** The posted limit where the sample was taken. Null when no limit is known for it. */
  speedLimit: Mph | null;
  /** Where the phone was, or null when no fix was paired with the sample. Events need one. */
  position: Position | null;
  /**
   * When `position` was measured, or null when unknown (samples from before it was stored).
   * Events without a position are placed on the sample nearest in this time, else in `at`
   * (utils/locatedLogs.ts locatedLogMeasuredAt).
   */
  fixAt: ClockTime | null;
  /**
   * The turning force of the newest motion reading when the sample was taken (the legacy
   * per-sample deviceMotion), or null when the drive had no motion reading yet.
   */
  turning: TurningForce | null;
};

/** The phone-handling events that may cost points (utils/distractionPolicy.ts SCORED_DISTRACTION_REASONS). */
type ScoredPhoneKind = "opened-while-driving";
/** The ones that are recorded, drawn and counted, but never scored: leaving looks the same as opening Maps. */
type RecordedPhoneKind = "left-the-app" | "returned-to-the-app";
/** Why a phone-handling event was raised: a cold launch mid-drive, or leaving or returning to the app. */
export type PhoneEventKind = ScoredPhoneKind | RecordedPhoneKind;

/**
 * A phone-handling event recorded during the trip, at its own fix when the recorder had a recent
 * one, else with no position (services/loggingService.ts logPhoneHandlingEvent).
 */
export type PhoneEvent = { at: ClockTime; kind: PhoneEventKind; position: Position | null };

/** Whether a phone event may cost points (utils/distractionPolicy.ts distractionEventScores). */
function scores(event: PhoneEvent): event is PhoneEvent & { kind: ScoredPhoneKind } {
  return event.kind === "opened-while-driving";
}

/** A standalone unsafe-turning record: one per threshold crossing of the 10 Hz motion check. */
export type UnsafeTurn = { at: ClockTime; force: TurningForce };

/** Everything a trip's score depends on. The drive feature builds it from storage. */
export type ScoringInput = {
  /** The trip's samples in recording order. */
  samples: readonly ScoringSample[];
  /** Unsafe-turning records in recording order. */
  turns: readonly UnsafeTurn[];
  /** Phone-handling events in recording order. */
  phoneEvents: readonly PhoneEvent[];
  /**
   * Minutes east of UTC on the phone when the trip started, so the time of day never moves when
   * the phone later changes timezone. Null when it was not recorded: then no record has a usable
   * local time, which is how the legacy formula treats a trip without timestamps.
   */
  utcOffsetMinutes: number | null;
  /** Mph over the limit before a sample counts as speeding. */
  speedingThreshold: Mph;
};

/** A sample with the acceleration the legacy recorder would have stored on it. */
export type DrivingSample = ScoringSample & { acceleration: MphPerSecond | null };

/**
 * Any record in the trip's log, sample, turn or phone event, in time order. Only samples have a
 * speed. `turning` is a sample's motion snapshot or a turn's force, else null.
 */
export type TripRecord = { at: ClockTime; speed: Mph | null; turning: TurningForce | null };

/** The six sub-scores (legacy `breakdown`). */
export type SubScores = {
  speedControl: Score;
  acceleration: Score;
  braking: Score;
  highSpeed: Score;
  timeOfDay: Score;
  distraction: Score;
};

/** The four groups the app shows, in display order (constants/scoring.ts SAFETY_SCORE_MVP_METRIC_CONFIG). */
const factorConfig = [
  {
    key: "speed",
    label: "Speed",
    description: "Stays near posted limits and avoids very high-speed exposure.",
    signals: ["speedControl", "highSpeed"],
  },
  {
    key: "smoothDriving",
    label: "Smooth driving",
    description: "Accelerates steadily without repeated hard launches.",
    signals: ["acceleration"],
  },
  {
    key: "braking",
    label: "Braking",
    description: "Slows down predictably and limits hard braking.",
    signals: ["braking"],
  },
  {
    key: "awareness",
    label: "Awareness",
    description: "Tracks higher-risk times of day and picking the phone up while moving.",
    signals: ["timeOfDay", "distraction"],
  },
] as const satisfies readonly {
  key: string;
  label: string;
  description: string;
  signals: readonly (keyof SubScores)[];
}[];

/** One of the four displayed groups. */
export type FactorKey = (typeof factorConfig)[number]["key"];

/** A displayed group with its score and band. */
export type Factor = (typeof factorConfig)[number] & { score: Score; band: Band };

/** The facts behind the sub-scores, as the trip screen's stats, habits and coaching read them. */
export type TripMetrics = {
  /** Samples that had both a speed and a posted limit. */
  samplesWithLimit: number;
  /** Samples over the limit by more than the threshold. Samples, not episodes. */
  speedingSamples: number;
  /** Mean mph beyond the threshold over the speeding samples. */
  averageOverThreshold: number;
  /** Seconds spent speeding: each gap ending in a speeding sample, capped at 10 s. */
  speedingSeconds: number;
  /** Speeding samples as a percentage of samples with a limit. */
  speedingPercent: number;
  /** Samples with a positive acceleration. */
  accelerationSamples: number;
  /** Mean of every positive acceleration, in mph/s. */
  averageAcceleration: number;
  /** Positive accelerations above 6 mph/s. */
  harshAccelerations: number;
  /** Samples with a negative acceleration. */
  brakingSamples: number;
  /** Mean magnitude of every negative acceleration, in mph/s. */
  averageBraking: number;
  /** Decelerations beyond 8 mph/s. */
  harshBrakes: number;
  /** Samples above 80 mph over samples with a speed. */
  highSpeedProportion: number;
  /** Records at night over records with a local time. */
  nightProportion: number;
  /** Records in a weekday rush hour over records with a local time. */
  rushHourProportion: number;
  /** Weighted night and rush-hour risk, capped at 1. */
  timeOfDayRiskProportion: number;
  /** Phone events that may cost points. */
  phonePickups: number;
  /** Times the driver left the app. Shown, never scored. */
  appExits: number;
  /** Every phone event, scored or not, as the focused-driving habit counts them. */
  appInteractions: number;
  /**
   * Samples that carry a motion snapshot (legacy motionDataPoints). Preserved oddity: the legacy
   * recorder wrote a snapshot on every sample, zeros when the sensor never read, so this is every
   * sample and the cornering habit is judged on every trip.
   */
  motionSamples: number;
  /**
   * Distinct unsafe turns: the combined markers holding a turning pin, or when there are none,
   * runs of turning records (services/tripSummaryService.ts unsafeTurningEvents).
   */
  unsafeTurns: number;
};

/**
 * A trip's score and everything the app shows about it. `unscored` is a trip with no samples:
 * the legacy app gave it 100 on every score, here it is its own case.
 */
export type TripScore =
  | { kind: "unscored" }
  | {
      kind: "scored";
      score: Score;
      band: Band;
      subScores: SubScores;
      factors: readonly Factor[];
      metrics: TripMetrics;
      /**
       * `count` is what the trip row and quick stats show: the combined markers, or 1 when there
       * are none but a sample trips a per-sample event test (safetyEvents.ts
       * persistedSafetyEventCount, tripSummaryService.ts). `speedingEvents` is the clustered
       * speeding pins Home's recent rows count (services/dashboardCache.ts badEventsCounts).
       * `highSpeedStretches` counts each rise above 80 mph.
       */
      events: {
        count: number;
        speedingEvents: number;
        highSpeedStretches: number;
        markers: readonly Marker[];
      };
      habits: HabitReport;
      coaching: readonly CoachingTip[];
    };

/**
 * Samples, turns and phone events merged in time order, a sample before an event at the same
 * millisecond: the legacy `trip.logs` minus connection markers.
 */
export function recordsOf(input: ScoringInput): readonly TripRecord[] {
  const records: TripRecord[] = [
    ...input.samples.map(({ at, speed, turning }) => ({ at, speed, turning })),
    ...input.turns.map(({ at, force }) => ({ at, speed: null, turning: force })),
    ...input.phoneEvents.map(({ at }) => ({ at, speed: null, turning: null })),
  ];
  return records.sort((left, right) => left.at - right.at);
}

/**
 * Unsafe turns counted from the records when no marker holds one: each record that tests unsafe
 * starts a new turn unless the previous record also did and is at most 2 s older
 * (utils/safetyEvents.ts unsafeTurningEventCount).
 */
function turnRuns(records: readonly TripRecord[]) {
  let count = 0;
  let previousAt: ClockTime | null = null;
  for (const { at, turning } of records) {
    if (turning === null || !isUnsafeTurning(turning)) {
      previousAt = null;
      continue;
    }
    if (previousAt === null || at - previousAt > 2_000) count += 1;
    previousAt = at;
  }
  return count;
}

/**
 * Each sample's acceleration against the previous one, rounded to 0.01 mph/s, null for the first
 * and for a sample whose time did not advance (which also does not become the reference).
 * Ported from utils/longitudinalAcceleration.ts recordLongitudinalSpeedSample, which the legacy
 * recorder (loggingService.ts logData) ran on every written sample.
 */
export function withAcceleration(samples: readonly ScoringSample[]): readonly DrivingSample[] {
  let reference: ScoringSample | null = null;
  return samples.map((sample) => {
    if (reference === null) {
      reference = sample;
      return { ...sample, acceleration: null };
    }
    const elapsedMs = sample.at - reference.at;
    if (elapsedMs <= 0) return { ...sample, acceleration: null };
    const raw = (sample.speed - reference.speed) / (elapsedMs / 1_000);
    reference = sample;
    return { ...sample, acceleration: toMphPerSecond(Math.round(raw * 100) / 100) };
  });
}

/** The speeding predicate: over the limit by strictly more than the threshold (safetyEvents.ts isSpeeding). */
function isSpeeding(speed: number, limit: number, threshold: number) {
  return speed - limit > threshold;
}

/** The local hour and weekday of a record, or null without a recorded offset. */
export function localTimeOf(at: ClockTime, utcOffsetMinutes: number | null) {
  if (utcOffsetMinutes === null) return null;
  const shifted = new Date(at + utcOffsetMinutes * 60_000);
  return { hour: shifted.getUTCHours(), weekday: shifted.getUTCDay() };
}

/** 23:00 to 04:59 local (constants/scoring.ts isSafetyScoreNightHour). */
export function isNightHour(hour: number) {
  return hour >= riskRules.nightStartHour || hour < riskRules.nightEndHour;
}

/** 07:00 to 08:59 and 16:00 to 17:59 on a weekday (constants/scoring.ts isSafetyScoreRushHour). */
export function isRushHour({ hour, weekday }: { hour: number; weekday: number }) {
  if (weekday === 0 || weekday === 6) return false;
  return (
    (hour >= riskRules.morningRushStartHour && hour < riskRules.morningRushEndHour) ||
    (hour >= riskRules.eveningRushStartHour && hour < riskRules.eveningRushEndHour)
  );
}

/**
 * `100 * exp(-k * d / M) * (1 - c * p)` with k 0.7, M 20, c 0.4, and 100 when nothing was
 * over (services/scoringService.ts calculateSpeedScore).
 */
function speedScore(averageDeviation: number, proportionSpeeding: number) {
  if (averageDeviation <= 0 && proportionSpeeding <= 0) return toScore(100);
  const speedPenalty = Math.exp((-0.7 * averageDeviation) / 20);
  const timePenalty = 1 - 0.4 * proportionSpeeding;
  return toScore(100 * speedPenalty * timePenalty);
}

/** Speeding counts over samples that have a limit (services/scoringService.ts calculateSpeedMetrics). */
function speedMetrics(samples: readonly ScoringSample[], threshold: number) {
  let withLimit = 0;
  let speeding = 0;
  let totalDeviation = 0;
  let seconds = 0;
  let previousAt: ClockTime | null = null;
  for (const { at, speed, speedLimit } of samples) {
    if (speedLimit !== null) {
      withLimit += 1;
      if (isSpeeding(speed, speedLimit, threshold)) {
        speeding += 1;
        totalDeviation += speed - speedLimit - threshold;
        if (previousAt !== null) seconds += Math.min((at - previousAt) / 1000, 10);
      }
    }
    previousAt = at;
  }
  return {
    samplesWithLimit: withLimit,
    speedingSamples: speeding,
    averageOverThreshold: speeding > 0 ? totalDeviation / speeding : 0,
    speedingSeconds: seconds,
    speedingPercent: withLimit > 0 ? (speeding / withLimit) * 100 : 0,
  };
}

/**
 * 100 at or below the event threshold, else falling linearly to 1 at `highLimit`
 * (utils/motionScoring.ts calculateUpperBoundScore).
 */
function upperBoundScore(average: number, eventThreshold: number, highLimit: number) {
  if (average <= eventThreshold) return toScore(100);
  return toScore(100 - ((average - eventThreshold) / (highLimit - eventThreshold)) * 99);
}

/**
 * The mean of every positive acceleration and of every deceleration's magnitude, with harsh
 * counts (services/scoringService.ts calculateAccelerationMetrics, calculateBrakingMetrics).
 */
function motionMetrics(samples: readonly DrivingSample[]) {
  let accelerationSamples = 0;
  let totalAcceleration = 0;
  let harshAccelerations = 0;
  let brakingSamples = 0;
  let totalBraking = 0;
  let harshBrakes = 0;
  for (const { acceleration } of samples) {
    if (acceleration === null) continue;
    if (acceleration > 0) {
      accelerationSamples += 1;
      totalAcceleration += acceleration;
      if (acceleration > eventThresholds.accelerationMphPerSec) harshAccelerations += 1;
    } else if (acceleration < 0) {
      brakingSamples += 1;
      totalBraking += Math.abs(acceleration);
      if (Math.abs(acceleration) > Math.abs(eventThresholds.brakingMphPerSec)) harshBrakes += 1;
    }
  }
  return {
    accelerationSamples,
    averageAcceleration: accelerationSamples > 0 ? totalAcceleration / accelerationSamples : 0,
    harshAccelerations,
    brakingSamples,
    averageBraking: brakingSamples > 0 ? totalBraking / brakingSamples : 0,
    harshBrakes,
  };
}

/** `round(100 * (1 - proportion * 0.8))` over samples above 80 mph (services/scoringService.ts calculateHighSpeedMetrics). */
function highSpeedMetrics(samples: readonly ScoringSample[]) {
  const above = samples.filter(({ speed }) => speed > riskRules.highSpeedThresholdMph).length;
  const proportion = samples.length > 0 ? above / samples.length : 0;
  return { proportion, score: toScore(100 * (1 - proportion * 0.8)) };
}

/**
 * Night records weigh 1 and weekday rush-hour records 0.35; `round(100 * (1 - risk * 0.5))` with
 * the weighted share capped at 1. Counts every record, phone events included
 * (services/scoringService.ts calculateTimeOfDayMetrics).
 */
function timeOfDayMetrics(records: readonly TripRecord[], utcOffsetMinutes: number | null) {
  let total = 0;
  let night = 0;
  let rushHour = 0;
  let weighted = 0;
  for (const { at } of records) {
    const local = localTimeOf(at, utcOffsetMinutes);
    if (local === null) continue;
    total += 1;
    if (isNightHour(local.hour)) {
      night += 1;
      weighted += 1;
    } else if (isRushHour(local)) {
      rushHour += 1;
      weighted += riskRules.rushHourRiskWeight;
    }
  }
  const risk = total > 0 ? Math.min(1, weighted / total) : 0;
  return {
    nightProportion: total > 0 ? night / total : 0,
    rushHourProportion: total > 0 ? rushHour / total : 0,
    timeOfDayRiskProportion: risk,
    score: toScore(100 * (1 - risk * 0.5)),
  };
}

/** Each rise above 80 mph starts a stretch; a record with no speed reads as 0 (services/tripSummaryService.ts countHighSpeedEvents). */
function highSpeedStretches(records: readonly TripRecord[]) {
  let count = 0;
  let wasAbove = false;
  for (const { speed } of records) {
    const above = (speed ?? 0) > riskRules.highSpeedThresholdMph;
    if (above && !wasAbove) count += 1;
    wasAbove = above;
  }
  return count;
}

/**
 * Whether any record trips a per-sample event test: speeding at the fixed 5 mph, harsh
 * acceleration or braking, an unsafe-turning record, or a scored phone event
 * (utils/safetyEvents.ts tripHasSafetyEvents). A sample's own motion snapshot does not count.
 */
function hasSafetyEvent(
  samples: readonly DrivingSample[],
  turns: readonly UnsafeTurn[],
  phonePickups: number,
) {
  return (
    phonePickups > 0 ||
    turns.some(({ force }) => isUnsafeTurning(force)) ||
    samples.some(
      ({ speed, speedLimit, acceleration }) =>
        (speedLimit !== null && isSpeeding(speed, speedLimit, eventThresholds.speedingMph)) ||
        (acceleration !== null &&
          (acceleration > eventThresholds.accelerationMphPerSec ||
            acceleration < eventThresholds.brakingMphPerSec)),
    )
  );
}

/** The rounded mean of a group's sub-scores (constants/scoring.ts getSafetyScoreMvpMetrics). */
export function factorsOf(subScores: SubScores): readonly Factor[] {
  return factorConfig.map((config) => {
    const signals: readonly Score[] = config.signals.map((signal) => subScores[signal]);
    const value = toScore(signals.reduce((total, next) => total + next, 0) / signals.length);
    return { ...config, score: value, band: bandOf(value) };
  });
}

/**
 * Scores one trip: the rounded mean of speed control, acceleration, braking, high speed and time
 * of day. Distraction is computed and shown but stays out of the mean, because no legacy caller
 * passed `distractionAffectsScore` (services/scoringService.ts calculateTripScore). The drive
 * feature calls it when a trip ends, when the formula version changes, and for the open trip.
 */
export function scoreTrip(input: ScoringInput): TripScore {
  if (input.samples.length === 0) return { kind: "unscored" };
  const records = recordsOf(input);
  const samples = withAcceleration(input.samples);
  const speed = speedMetrics(samples, input.speedingThreshold);
  const motion = motionMetrics(samples);
  const highSpeed = highSpeedMetrics(samples);
  const timeOfDay = timeOfDayMetrics(records, input.utcOffsetMinutes);
  const phonePickups = input.phoneEvents.filter(scores).length;
  const subScores: SubScores = {
    speedControl: speedScore(speed.averageOverThreshold, speed.speedingPercent / 100),
    acceleration:
      motion.accelerationSamples > 0
        ? upperBoundScore(motion.averageAcceleration, eventThresholds.accelerationMphPerSec, 12)
        : toScore(100),
    braking:
      motion.brakingSamples > 0
        ? upperBoundScore(motion.averageBraking, Math.abs(eventThresholds.brakingMphPerSec), 15)
        : toScore(100),
    highSpeed: highSpeed.score,
    timeOfDay: timeOfDay.score,
    // Each scored event costs 3 points, floor 50 (calculateDistractionMetrics).
    distraction: toScore(Math.max(50, 100 - phonePickups * 3)),
  };
  const core = [
    subScores.speedControl,
    subScores.acceleration,
    subScores.braking,
    subScores.highSpeed,
    subScores.timeOfDay,
  ];
  const score = toScore(core.reduce((total, next) => total + next, 0) / core.length);
  const located = locatedEvents(samples, input, {
    speedingMph: input.speedingThreshold,
    accelerationMphPerSec: eventThresholds.accelerationMphPerSec,
    brakingMphPerSec: eventThresholds.brakingMphPerSec,
  });
  const turningMarkers = located.markers.filter(({ kinds }) =>
    kinds.includes("unsafeTurning"),
  ).length;
  const metrics: TripMetrics = {
    ...speed,
    ...motion,
    highSpeedProportion: highSpeed.proportion,
    nightProportion: timeOfDay.nightProportion,
    rushHourProportion: timeOfDay.rushHourProportion,
    timeOfDayRiskProportion: timeOfDay.timeOfDayRiskProportion,
    phonePickups,
    // Only actual exits: a return or a cold launch is not leaving (distractionPolicy.ts countAppExitEvents).
    appExits: input.phoneEvents.filter(({ kind }) => kind === "left-the-app").length,
    appInteractions: input.phoneEvents.length,
    motionSamples: input.samples.length,
    unsafeTurns: turningMarkers > 0 ? turningMarkers : turnRuns(records),
  };
  const stretches = highSpeedStretches(records);
  const fallback = hasSafetyEvent(samples, input.turns, phonePickups) ? 1 : 0;
  return {
    kind: "scored",
    score,
    band: bandOf(score),
    subScores,
    factors: factorsOf(subScores),
    metrics,
    events: {
      count: located.markers.length > 0 ? located.markers.length : fallback,
      speedingEvents: located.speedingPins,
      highSpeedStretches: stretches,
      markers: located.markers,
    },
    habits: habitsFor(metrics, { highSpeedStretches: stretches, recordCount: records.length }),
    coaching: coachingFor(subScores, metrics, stretches),
  };
}
