declare const mph: unique symbol;
declare const mphPerSecond: unique symbol;
declare const score: unique symbol;
declare const turningForce: unique symbol;

/** A speed in miles per hour, unrounded. Scoring works in mph, as the legacy app does. */
export type Mph = number & { readonly [mph]: true };

/** A change of speed in mph per second, rounded to 0.01 as the legacy recorder stores it. */
export type MphPerSecond = number & { readonly [mphPerSecond]: true };

/** A whole-number score from 1 to 100. Every sub-score, group and trip score is one. */
export type Score = number & { readonly [score]: true };

function isMph(value: number): value is Mph {
  return Number.isFinite(value);
}

function isMphPerSecond(value: number): value is MphPerSecond {
  return Number.isFinite(value);
}

/** Narrows a number to a Score when it is a whole number from 1 to 100. Stored rows pass through it. */
export function isScore(value: number): value is Score {
  return Number.isInteger(value) && value >= 1 && value <= 100;
}

/** Brands a finite number as mph. The drive feature converts each stored km/h through it. */
export function toMph(value: number): Mph {
  if (!isMph(value)) throw new Error(`${value} is not a speed.`);
  return value;
}

/** Brands an acceleration that is already rounded to hundredths. */
export function toMphPerSecond(value: number): MphPerSecond {
  if (!isMphPerSecond(value)) throw new Error(`${value} is not an acceleration.`);
  return value;
}

/**
 * What the legacy app calls a turn's "g-force": the larger of |x| and |y| of the phone's
 * DeviceMotion acceleration, rounded to 0.001. Preserved oddity: the value is the sensor's raw
 * m/s² with gravity removed, never converted to g, though the legacy copy and threshold say g.
 */
export type TurningForce = number & { readonly [turningForce]: true };

/** Narrows a stored number to a TurningForce: finite and not negative. */
export function isTurningForce(value: number): value is TurningForce {
  return Number.isFinite(value) && value >= 0;
}

/**
 * The turning force of one motion reading, from its x and y acceleration
 * (utils/safetyEvents.ts getTurningGForce). The recorder calls it on every motion reading.
 */
export function toTurningForce(x: number, y: number): TurningForce {
  const force = Math.round(Math.max(Math.abs(x), Math.abs(y)) * 1000) / 1000;
  if (!isTurningForce(force)) throw new Error(`${x}, ${y} is not a motion reading.`);
  return force;
}

/**
 * Rounds and clamps a formula's raw result into a Score, as every legacy formula ends:
 * `Math.max(1, Math.min(100, Math.round(raw)))`.
 */
export function toScore(raw: number): Score {
  const clamped = Math.max(1, Math.min(100, Math.round(raw)));
  if (!isScore(clamped)) throw new Error(`${raw} cannot become a score.`);
  return clamped;
}

/** The five score bands, best first. Ported from scoreColorUtils.ts SCORE_BANDS. */
const bands = [
  { min: 90, name: "excellent", label: "Excellent" },
  { min: 80, name: "good", label: "Good" },
  { min: 70, name: "fair", label: "Fair" },
  { min: 60, name: "weak", label: "Weak" },
  { min: 0, name: "poor", label: "Poor" },
] as const;

/** A score's band: `name` picks its colour, `label` is the word shown beside it. */
export type Band = (typeof bands)[number];

/** The band a score falls in (scoreColorUtils.ts getScoreLabel / getScoreColor). */
export function bandOf(value: Score): Band {
  const band = bands.find(({ min }) => value >= min);
  if (!band) throw new Error(`No band holds ${value}.`);
  return band;
}
