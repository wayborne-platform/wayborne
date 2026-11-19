// The legacy trip score as pure functions: samples and context in, a typed result out.
export { type Deduction, deductionsFor } from "./deductions";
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
  type ScoringInput,
  scoreFormulaVersion,
  scoreTrip,
  type TripMetrics,
  type TripScore,
  toSpeedingThreshold,
} from "./scoreTrip";
export { type Band, bandOf, isScore, type Mph, type Score, toMph } from "./units";
