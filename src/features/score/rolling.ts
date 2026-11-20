import type { ClockTime } from "@/lib/clock";
import { formatSpeedingTime, type Habit, type HabitKey, habitLabels } from "./habits";
import {
  type Factor,
  type FactorKey,
  factorsOf,
  type SubScores,
  type TripScore,
} from "./scoreTrip";
import { type Band, bandOf, type Score, toScore } from "./units";

/*
 * Home's rolling safety score and habit trend, ported from utils/rollingScoreAggregation.ts,
 * constants/scoring.ts (groups, weakest metric, summary), screens/HomeScreen.tsx
 * (getWeakestMetricTip) and utils/drivingHabits.ts (buildDrivingHabitOverview). Pure: the drive
 * feature passes what it stored per trip and the time to measure the window from.
 */

/** How far back a trip may start and still count, in days (ROLLING_SCORE_WINDOW_DAYS). */
const rollingWindowDays = 30;
/** Groups at or above this are healthy; only one below it is called out (SAFETY_SCORE_FOCUS_THRESHOLD). */
const focusThreshold = 90;
/** Trips the habit trend reads, newest first (HABIT_TREND_TRIP_LIMIT). */
export const habitTripLimit = 7;
/** Trips needed before the trend compares recent with earlier (HABIT_TREND_MIN_TRIPS). */
export const habitTrendMinTrips = 4;
/** Percentage points of change that count as a direction (drivingHabits.ts TREND_SIGNIFICANCE). */
const trendSignificance = 10;

/** What a habit came to on one trip: good, dangerous, or null when the trip could not judge it. */
type HabitOutcome = Habit["kind"] | null;

/**
 * What storage keeps of an ended, scored trip, so Home never reads samples: the trip score, the
 * six sub-scores, the two facts the summary line can cite, and each habit's outcome.
 */
export type StoredTripFacts = {
  startedAt: ClockTime;
  score: Score;
  subScores: SubScores;
  /** Seconds over the limit by more than the threshold (the legacy per-trip speedingDuration). */
  speedingSeconds: number;
  phonePickups: number;
  habits: Readonly<Record<HabitKey, HabitOutcome>>;
};

/** The facts of a scored trip that storage keeps. The drive feature calls it when it stores a score. */
export function storedFactsOf(
  tripScore: Extract<TripScore, { kind: "scored" }>,
): Omit<StoredTripFacts, "startedAt"> {
  const outcome = (key: HabitKey): HabitOutcome =>
    tripScore.habits.assessments.find((habit) => habit.key === key)?.kind ?? null;
  return {
    score: tripScore.score,
    subScores: tripScore.subScores,
    speedingSeconds: tripScore.metrics.speedingSeconds,
    phonePickups: tripScore.metrics.phonePickups,
    habits: {
      speed: outcome("speed"),
      acceleration: outcome("acceleration"),
      braking: outcome("braking"),
      focus: outcome("focus"),
      cornering: outcome("cornering"),
    },
  };
}

/** The earliest start that still counts at `now`. Storage reads every ended trip from here on. */
export function rollingWindowStart(now: ClockTime) {
  return now - rollingWindowDays * 24 * 60 * 60 * 1000;
}

/**
 * Home's score. `none` is a driver with no trip in the window: the legacy app computed a hidden
 * default of 70 here, this app has no number at all. `summary` and `tip` are the lines under the
 * dial; `weakest` is the group whose tile number is coloured.
 */
export type RollingScore =
  | { kind: "none" }
  | {
      kind: "scored";
      score: Score;
      band: Band;
      factors: readonly Factor[];
      weakest: FactorKey | null;
      summary: string;
      tip: string | null;
      tripsAnalyzed: number;
    };

/** The rounded mean of a value over the trips (rollingScoreAggregation.ts aggregateTripScores). */
function mean(trips: readonly StoredTripFacts[], value: (trip: StoredTripFacts) => number) {
  return toScore(trips.reduce((total, trip) => total + value(trip), 0) / trips.length);
}

/** The lowest group under 90, the earlier one on a tie (constants/scoring.ts getWeakestMvpMetric). */
function weakestOf(factors: readonly Factor[]) {
  return factors.reduce<Factor | null>(
    (weakest, factor) =>
      factor.score < focusThreshold && (weakest === null || factor.score < weakest.score)
        ? factor
        : weakest,
    null,
  );
}

/**
 * The recorded fact behind a group, over the window, or null when there is no honest one
 * (constants/scoring.ts MVP_METRIC_EVIDENCE). Smooth driving and braking never have one.
 */
function evidenceFor(key: FactorKey, speedingSeconds: number, phonePickups: number) {
  switch (key) {
    case "speed": {
      const time = formatSpeedingTime(speedingSeconds);
      return time && `${time} over the speed limit`;
    }
    case "smoothDriving":
    case "braking":
      return null;
    case "awareness":
      return phonePickups > 0
        ? `${phonePickups} phone ${phonePickups === 1 ? "pickup" : "pickups"} while moving`
        : null;
  }
}

/** One habit to try for the weakest group (screens/HomeScreen.tsx getWeakestMetricTip). */
function tipFor(key: FactorKey, phonePickups: number) {
  switch (key) {
    case "speed":
      return "Ease back before speed builds after merges.";
    case "smoothDriving":
      return "Roll into the throttle after stops.";
    case "braking":
      return "Look farther ahead so you can brake earlier.";
    case "awareness":
      return phonePickups > 0
        ? "Keep the phone down while the car moves."
        : "Late-night drives weigh on this score. Shift them earlier when you can.";
  }
}

/**
 * The rolling score at `now` over `trips` (every ended, scored trip that might count). A trip
 * counts when it started at or after 30 days before `now`, later starts included; each counts
 * once. The score and each sub-score are rounded means across trips, and the groups are rounded
 * means of those (rollingScoreAggregation.ts selectRollingScoreTrips and aggregateTripScores,
 * constants/scoring.ts getSafetyScoreMvpMetrics and getSafetyScoreSummary).
 */
export function rollingScore(trips: readonly StoredTripFacts[], now: ClockTime): RollingScore {
  const start = rollingWindowStart(now);
  const counted = trips.filter((trip) => trip.startedAt >= start);
  if (counted.length === 0) return { kind: "none" };
  const score = mean(counted, (trip) => trip.score);
  const factors = factorsOf({
    speedControl: mean(counted, (trip) => trip.subScores.speedControl),
    acceleration: mean(counted, (trip) => trip.subScores.acceleration),
    braking: mean(counted, (trip) => trip.subScores.braking),
    highSpeed: mean(counted, (trip) => trip.subScores.highSpeed),
    timeOfDay: mean(counted, (trip) => trip.subScores.timeOfDay),
    distraction: mean(counted, (trip) => trip.subScores.distraction),
  });
  // Pooled over the window, as the legacy combined metrics are: per-trip sums.
  const speedingSeconds = counted.reduce((total, trip) => total + trip.speedingSeconds, 0);
  const phonePickups = counted.reduce((total, trip) => total + trip.phonePickups, 0);
  const window = counted.length === 1 ? "your last trip" : `your last ${counted.length} trips`;
  const weakest = weakestOf(factors);
  const evidence = weakest && evidenceFor(weakest.key, speedingSeconds, phonePickups);
  return {
    kind: "scored",
    score,
    band: bandOf(score),
    factors,
    weakest: weakest?.key ?? null,
    summary:
      weakest === null
        ? `No weak spots in ${window}.`
        : evidence
          ? `${weakest.label} is your weakest area. ${evidence} in ${window}.`
          : `${weakest.label} is your weakest area at ${weakest.score}.`,
    tip: weakest && tipFor(weakest.key, phonePickups),
    tripsAnalyzed: counted.length,
  };
}

/** One trip's column in the habit chart. */
type HabitPoint = {
  startedAt: ClockTime;
  goodCount: number;
  dangerousCount: number;
  safeRate: number;
};

/** One habit across the trend's trips: on how many it was good or dangerous, of those that judged it. */
type HabitRow = {
  key: HabitKey;
  label: string;
  good: number;
  dangerous: number;
  tripCount: number;
};

/**
 * Home's habit panel. `points` run oldest to newest. `rows` list habits with a dangerous trip
 * first, most dangerous first, then the rest. `trend` is `building` under four trips, else the
 * change in good share, recent against earlier, in whole percentage points.
 */
export type HabitTrend = {
  tripCount: number;
  points: readonly HabitPoint[];
  rows: readonly HabitRow[];
  trend: { kind: "building" } | { kind: "improving" | "steady" | "needs-attention"; delta: number };
};

/** The legacy habit order, which breaks ties between rows (drivingHabits.ts HABIT_ORDER). */
const habitOrder = Object.keys(habitLabels).filter((key): key is HabitKey =>
  Object.hasOwn(habitLabels, key),
);

/** The mean good share of some points, unrounded (drivingHabits.ts averageSafeRate). */
function averageSafeRate(points: readonly HabitPoint[]) {
  return points.length === 0
    ? 0
    : points.reduce((total, point) => total + point.safeRate, 0) / points.length;
}

/**
 * Habits with at least one trip of `kind`, by that count, most first, ties in habit order. The
 * trip count is the trips that judged the habit (drivingHabits.ts aggregateOccurrences).
 */
function occurrences(trips: readonly StoredTripFacts[], kind: Habit["kind"]) {
  return habitOrder
    .map((key) => {
      const judged = trips.map((trip) => trip.habits[key]).filter((outcome) => outcome !== null);
      return {
        key,
        count: judged.filter((outcome) => outcome === kind).length,
        tripCount: judged.length,
      };
    })
    .filter((tally) => tally.count > 0)
    .sort((left, right) => right.count - left.count);
}

/**
 * The habit trend over the newest seven ended trips, newest first in `trips`, skipping those that
 * judged no habit (drivingHabits.ts buildDrivingHabitOverview, with the row order of
 * components/DrivingHabits.tsx HabitSplitList). Compares the three newest trips with up to three
 * of the oldest, never overlapping.
 */
export function habitTrend(trips: readonly StoredTripFacts[]): HabitTrend {
  const window = trips
    .slice(0, habitTripLimit)
    .filter((trip) => habitOrder.some((key) => trip.habits[key] !== null));
  const points = window.toReversed().map((trip): HabitPoint => {
    const outcomes = habitOrder.map((key) => trip.habits[key]).filter((kind) => kind !== null);
    const goodCount = outcomes.filter((kind) => kind === "good").length;
    return {
      startedAt: trip.startedAt,
      goodCount,
      dangerousCount: outcomes.length - goodCount,
      safeRate: Math.round((goodCount / outcomes.length) * 100),
    };
  });
  const good = occurrences(window, "good");
  const dangerous = occurrences(window, "dangerous");
  const rows = [...dangerous, ...good]
    .filter((tally, index, all) => all.findIndex((other) => other.key === tally.key) === index)
    .map(({ key, tripCount }) => ({
      key,
      label: habitLabels[key],
      tripCount,
      good: good.find((tally) => tally.key === key)?.count ?? 0,
      dangerous: dangerous.find((tally) => tally.key === key)?.count ?? 0,
    }));
  if (points.length < habitTrendMinTrips)
    return { tripCount: window.length, points, rows, trend: { kind: "building" } };
  const recent = points.slice(-3);
  const earlier = points.slice(0, Math.min(3, points.length - 3));
  const delta = Math.round(averageSafeRate(recent) - averageSafeRate(earlier));
  return {
    tripCount: window.length,
    points,
    rows,
    trend: {
      kind:
        delta >= trendSignificance
          ? "improving"
          : delta <= -trendSignificance
            ? "needs-attention"
            : "steady",
      delta,
    },
  };
}
