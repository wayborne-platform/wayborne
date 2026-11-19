import type { ClockTime } from "@/lib/clock";
import {
  eventThresholds,
  type Factor,
  type ScoringInput,
  type SubScores,
  type TripScore,
  isNightHour,
  isRushHour,
  localTimeOf,
  recordsOf,
  riskRules,
  withAcceleration,
} from "./scoreTrip";

/*
 * What changed each displayed group's score, ported from utils/tripScoreDeductions.ts
 * buildTripScoreDeductionTimeline. The group's lost points are split across the samples that
 * caused them in hundredths of a point; they explain the rounded score, they are not marginal
 * recalculations. A group at 100 lists nothing, even when the trip had harsh events.
 */

/** One row under an expanded group. `at` is null for a loss no record explains. */
export type Deduction = {
  id: string;
  at: ClockTime | null;
  title: string;
  observed: string;
  reason: string;
  /** Points in hundredths, always above zero. */
  points: number;
};

/** A group's deductions. `points` is 100 minus the group's score; the rows add up to it. */
export type FactorDeductions = { points: number; deductions: readonly Deduction[] };

type Candidate = Omit<Deduction, "points"> & { signal: keyof SubScores; weight: number };

/** One decimal, dropping ".0" (tripScoreDeductions.ts formatNumber). */
function formatNumber(value: number) {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** The time a record was taken, in the phone's current locale and timezone, as the legacy app shows it. */
function timeLabel(at: ClockTime) {
  return new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** Every record that could explain a lost point, tagged with the sub-score it belongs to. */
function candidatesOf(input: ScoringInput): Candidate[] {
  const samples = withAcceleration(input.samples);
  const candidates: Candidate[] = [];
  const threshold = input.speedingThreshold;
  samples.forEach(({ at, speed, speedLimit }, index) => {
    if (speedLimit === null || speed - speedLimit <= threshold) return;
    const overLimit = speed - speedLimit;
    candidates.push({
      id: `speedControl:${at}:${index}`,
      signal: "speedControl",
      at,
      title: "Speeding",
      observed: `${formatNumber(speed)} mph`,
      reason: `${formatNumber(overLimit)} mph over the ${formatNumber(speedLimit)} mph limit`,
      weight: Math.max(0.01, overLimit - threshold),
    });
  });
  samples.forEach(({ at, speed }, index) => {
    if (speed <= riskRules.highSpeedThresholdMph) return;
    candidates.push({
      id: `highSpeed:${at}:${index}`,
      signal: "highSpeed",
      at,
      title: "High-speed driving",
      observed: `${formatNumber(speed)} mph`,
      reason: `Above the ${riskRules.highSpeedThresholdMph} mph threshold`,
      weight: 1,
    });
  });
  const accelerationLimit = eventThresholds.accelerationMphPerSec;
  samples.forEach(({ at, acceleration }, index) => {
    if (acceleration === null || acceleration <= accelerationLimit) return;
    candidates.push({
      id: `acceleration:${at}:${index}`,
      signal: "acceleration",
      at,
      title: "Hard acceleration",
      observed: `${formatNumber(acceleration)} mph/s`,
      reason: `Above the ${formatNumber(accelerationLimit)} mph/s event threshold`,
      weight: acceleration - accelerationLimit,
    });
  });
  const brakingLimit = Math.abs(eventThresholds.brakingMphPerSec);
  samples.forEach(({ at, acceleration }, index) => {
    if (acceleration === null || acceleration >= -brakingLimit) return;
    candidates.push({
      id: `braking:${at}:${index}`,
      signal: "braking",
      at,
      title: "Hard braking",
      observed: `${formatNumber(acceleration)} mph/s`,
      reason: `Below the ${formatNumber(-brakingLimit)} mph/s event threshold`,
      weight: Math.abs(acceleration) - brakingLimit,
    });
  });
  recordsOf(input).forEach(({ at }, index) => {
    const local = localTimeOf(at, input.utcOffsetMinutes);
    if (local === null) return;
    if (isNightHour(local.hour))
      candidates.push({
        id: `timeOfDay:${at}:${index}`,
        signal: "timeOfDay",
        at,
        title: "Night driving",
        observed: timeLabel(at),
        reason: "Recorded between 11 PM and 5 AM",
        weight: 1,
      });
    else if (isRushHour(local))
      candidates.push({
        id: `timeOfDay:${at}:${index}`,
        signal: "timeOfDay",
        at,
        title: "Rush-hour driving",
        observed: timeLabel(at),
        reason: "Recorded during a weekday commute window",
        weight: riskRules.rushHourRiskWeight,
      });
  });
  input.phoneEvents.forEach(({ at, kind }, index) => {
    if (kind !== "opened-while-driving") return;
    candidates.push({
      id: `distraction:${at}:${index}`,
      signal: "distraction",
      at,
      title: "Phone pickup",
      observed: "Wayborne opened while driving",
      reason: "A cold launch while moving counts against awareness",
      weight: 3,
    });
  });
  return candidates;
}

/**
 * Splits `targetPoints` across the candidates in hundredths by their contribution, largest
 * remainder first, so the rows add up exactly. Rows that get nothing are dropped and the rest
 * sorted by time, unexplained losses last (tripScoreDeductions.ts allocatePoints).
 */
function allocate(
  candidates: readonly (Candidate & { contribution: number })[],
  targetPoints: number,
): readonly Deduction[] {
  if (targetPoints <= 0 || candidates.length === 0) return [];
  const targetUnits = Math.round(targetPoints * 100);
  const total = candidates.reduce((sum, { contribution }) => sum + contribution, 0);
  const exact = candidates.map(({ contribution }) =>
    total > 0 ? (targetUnits * contribution) / total : targetUnits / candidates.length,
  );
  const units = exact.map(Math.floor);
  const remaining = targetUnits - units.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((left, right) => right.remainder - left.remainder || left.index - right.index);
  for (let step = 0; step < remaining; step += 1) {
    const target = order[step % order.length];
    if (target) units[target.index] = (units[target.index] ?? 0) + 1;
  }
  return candidates
    .map(({ id, at, title, observed, reason }, index) => ({
      id,
      at,
      title,
      observed,
      reason,
      points: (units[index] ?? 0) / 100,
    }))
    .filter(({ points }) => points > 0)
    .sort((left, right) => {
      if (left.at === null) return right.at === null ? 0 : 1;
      if (right.at === null) return -1;
      return left.at - right.at;
    });
}

/**
 * The displayed groups of a scored trip, in display order, each with its deductions. Each
 * sub-score's loss is split across its candidates by weight; a sub-score that lost points with
 * no candidate gets one "Other contributing factors" row. The trip screen calls it when a trip
 * is opened.
 */
export function deductionsFor(
  input: ScoringInput,
  scored: Extract<TripScore, { kind: "scored" }>,
): readonly (Factor & FactorDeductions)[] {
  const candidates = candidatesOf(input);
  return scored.factors.map((factor) => {
    const weighted: (Candidate & { contribution: number })[] = [];
    for (const signal of factor.signals) {
      const loss = 100 - scored.subScores[signal];
      if (loss <= 0) continue;
      const own = candidates.filter((candidate) => candidate.signal === signal);
      if (own.length === 0) {
        weighted.push({
          id: `${signal}:unattributed`,
          signal,
          at: null,
          title: "Other contributing factors",
          observed: "Saved score deduction",
          reason: "No matching event is available in this trip's logs",
          weight: 1,
          contribution: loss,
        });
        continue;
      }
      const totalWeight = own.reduce((sum, { weight }) => sum + weight, 0);
      for (const candidate of own)
        weighted.push({
          ...candidate,
          contribution: loss * (totalWeight > 0 ? candidate.weight / totalWeight : 1 / own.length),
        });
    }
    const points = 100 - factor.score;
    return { ...factor, points, deductions: allocate(weighted, points) };
  });
}
