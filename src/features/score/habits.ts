import type { SubScores, TripMetrics } from "./scoreTrip";

/*
 * The trip screen's driving habits and coaching tips, ported from utils/drivingHabits.ts
 * buildDrivingHabitReport and utils/tripCoaching.ts getTripCoachingTips, copy included.
 */

/** The habits a trip can be judged on (drivingHabits.ts DrivingHabitKey). */
export type HabitKey = "speed" | "acceleration" | "braking" | "focus" | "cornering";

/** Each habit's name, in the legacy report order (drivingHabits.ts HABIT_ORDER). */
export const habitLabels = {
  speed: "Speed control",
  acceleration: "Smooth acceleration",
  braking: "Gentle braking",
  focus: "Focused driving",
  cornering: "Calm cornering",
} as const satisfies Record<HabitKey, string>;

/** One habit the trip was judged on. */
export type Habit = {
  key: HabitKey;
  label: string;
  kind: "good" | "dangerous";
  detail: string;
};

/** The habits observed on a trip, split by kind. `safeRate` is the good share in whole percent. */
export type HabitReport = {
  assessments: readonly Habit[];
  good: readonly Habit[];
  dangerous: readonly Habit[];
  safeRate: number;
};

/** "40 sec", "4 min", "1h 5m", or null when it rounds to nothing (constants/scoring.ts formatSpeedingTime). */
export function formatSpeedingTime(seconds: number) {
  const rounded = Math.round(seconds);
  if (!Number.isFinite(rounded) || rounded <= 0) return null;
  if (rounded < 60) return `${rounded} sec`;
  const minutes = Math.floor(rounded / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function pluralize(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

/**
 * Judges each habit the trip has telemetry for. A habit with no telemetry is left out, never
 * counted as good. `recordCount` is every record in the trip, turns and phone events included.
 * Focused driving counts every phone event, scored or not: the card informs, it does not judge.
 * Calm cornering is judged whenever a sample carries motion, so any drive with the sensor running
 * is judged on it.
 */
export function habitsFor(
  metrics: TripMetrics,
  trip: { highSpeedStretches: number; recordCount: number },
): HabitReport {
  const candidates = [
    {
      key: "speed",
      label: habitLabels.speed,
      observed:
        metrics.samplesWithLimit > 0 || metrics.speedingSamples > 0 || trip.highSpeedStretches > 0,
      eventCount: metrics.speedingSamples + trip.highSpeedStretches,
      goodDetail: "No speeding or 80+ mph exposure detected.",
      dangerousDetail: [
        metrics.speedingSamples > 0
          ? `${formatSpeedingTime(metrics.speedingSeconds) ?? "Briefly"} over the limit`
          : null,
        trip.highSpeedStretches > 0
          ? `${pluralize(trip.highSpeedStretches, "stretch", "stretches")} above 80 mph`
          : null,
      ]
        .filter((detail) => detail !== null)
        .join(" · "),
    },
    {
      key: "acceleration",
      label: habitLabels.acceleration,
      observed: metrics.accelerationSamples > 0 || metrics.harshAccelerations > 0,
      eventCount: metrics.harshAccelerations,
      goodDetail: "No harsh acceleration detected.",
      dangerousDetail: `${pluralize(metrics.harshAccelerations, "harsh acceleration event")} detected.`,
    },
    {
      key: "braking",
      label: habitLabels.braking,
      observed: metrics.brakingSamples > 0 || metrics.harshBrakes > 0,
      eventCount: metrics.harshBrakes,
      goodDetail: "No harsh braking detected.",
      dangerousDetail: `${pluralize(metrics.harshBrakes, "harsh braking event")} detected.`,
    },
    {
      key: "focus",
      label: habitLabels.focus,
      observed: metrics.samplesWithLimit > 0 || trip.recordCount > 0,
      eventCount: metrics.appInteractions,
      goodDetail: "No app use recorded while driving.",
      dangerousDetail: `${pluralize(metrics.appInteractions, "app interaction")} while driving.`,
    },
    {
      key: "cornering",
      label: habitLabels.cornering,
      observed: metrics.motionSamples > 0 || metrics.unsafeTurns > 0,
      eventCount: metrics.unsafeTurns,
      goodDetail: "No unsafe turns detected.",
      dangerousDetail: `${pluralize(metrics.unsafeTurns, "unsafe turn")} detected.`,
    },
  ] as const satisfies readonly {
    key: HabitKey;
    label: string;
    observed: boolean;
    eventCount: number;
    goodDetail: string;
    dangerousDetail: string;
  }[];

  const assessments = candidates
    .filter(({ observed }) => observed)
    .map(({ key, label, eventCount, goodDetail, dangerousDetail }): Habit => ({
      key,
      label,
      kind: eventCount > 0 ? "dangerous" : "good",
      detail: eventCount > 0 ? dangerousDetail : goodDetail,
    }));
  const good = assessments.filter(({ kind }) => kind === "good");
  return {
    assessments,
    good,
    dangerous: assessments.filter(({ kind }) => kind === "dangerous"),
    safeRate: assessments.length > 0 ? Math.round((good.length / assessments.length) * 100) : 0,
  };
}

/** A coaching tip. `tone` picks the icon colour: green, amber or red. */
export type CoachingTip = {
  id: string;
  title: string;
  body: string;
  tone: "positive" | "focus" | "risk";
  icon: "speedometer" | "flash" | "car-brake-hold" | "phone-off" | "weather-night" | "shield-check";
};

/** Up to four tips for the weakest signals, or one positive tip when none needs work. */
export function coachingFor(
  subScores: SubScores,
  metrics: TripMetrics,
  highSpeedStretches: number,
): readonly CoachingTip[] {
  const tips: CoachingTip[] = [];
  if (metrics.speedingSamples > 0 || subScores.speedControl < 80)
    tips.push({
      id: "speed-control",
      title: "Ease back before speed builds",
      body: "Settle near the posted limit sooner, especially after turns, merges, and open stretches.",
      tone: subScores.speedControl < 70 ? "risk" : "focus",
      icon: "speedometer",
    });
  if (highSpeedStretches > 0 || metrics.highSpeedProportion > 0)
    tips.push({
      id: "high-speed",
      title: "Avoid 80+ mph exposure",
      body: "High-speed minutes can drag down an otherwise solid trip. Give yourself extra time on faster routes.",
      tone: subScores.highSpeed < 75 ? "risk" : "focus",
      icon: "speedometer",
    });
  if (metrics.harshAccelerations > 0 || subScores.acceleration < 80)
    tips.push({
      id: "acceleration",
      title: "Use steadier throttle",
      body: "Roll into acceleration instead of launching. It keeps the drive smoother and easier to predict.",
      tone: subScores.acceleration < 70 ? "risk" : "focus",
      icon: "flash",
    });
  if (metrics.harshBrakes > 0 || subScores.braking < 80)
    tips.push({
      id: "braking",
      title: "Create more stopping room",
      body: "Look farther ahead and leave a larger gap so stops can happen gradually.",
      tone: subScores.braking < 70 ? "risk" : "focus",
      icon: "car-brake-hold",
    });
  if (metrics.phonePickups > 0 || subScores.distraction < 90)
    tips.push({
      id: "phone-handling",
      title: "Set up before you set off",
      body: "Choose your route and audio before moving, then leave the phone alone for the rest of the drive.",
      tone: metrics.phonePickups > 0 ? "risk" : "focus",
      icon: "phone-off",
    });
  if (metrics.nightProportion > 0.2 || subScores.timeOfDay < 80)
    tips.push({
      id: "night-driving",
      title: "Treat night drives as higher risk",
      body: "When late drives are unavoidable, slow the pace and leave more space for limited visibility.",
      tone: subScores.timeOfDay < 75 ? "risk" : "focus",
      icon: "weather-night",
    });
  if (tips.length === 0)
    tips.push({
      id: "steady-trip",
      title: "Keep this pattern going",
      body: "This trip stayed steady across the major safety signals. Repeat the same pace and spacing next time.",
      tone: "positive",
      icon: "shield-check",
    });
  return tips.slice(0, 4);
}
