// The legacy trip score as pure functions: samples and context in, a typed result out.
export { type Deduction, deductionsFor } from "./deductions";
export { isUnsafeTurning, type Marker, type MarkerEvent } from "./events";
export type { CoachingTip, Habit, HabitKey } from "./habits";
export {
  type HabitTrend,
  habitTrend,
  habitTripLimit,
  habitTrendMinTrips,
  type RollingScore,
  rollingScore,
  rollingWindowStart,
  type StoredTripFacts,
  storedFactsOf,
} from "./rolling";
export {
  defaultSpeedingThreshold,
  type FactorKey,
  type PhoneEvent,
  type PhoneEventKind,
  type ScoringInput,
  scoreFormulaVersion,
  scoreTrip,
  type TripMetrics,
  type TripScore,
  toSpeedingThreshold,
  type UnsafeTurn,
} from "./scoreTrip";
export {
  type Band,
  bandOf,
  isScore,
  isTurningForce,
  type Mph,
  type Score,
  toMph,
  toTurningForce,
  type TurningForce,
} from "./units";
