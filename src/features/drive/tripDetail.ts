import type { Position } from "@/features/location";
import { deductionsFor, scoreTrip, type TripScore } from "@/features/score";
import { isTripId } from "./lifecycle";
import { openTripStorage, type TripSummary } from "./storage";

/** The trip screen's data: the trip, its score, and each displayed group with its deductions. */
export type TripDetail =
  | {
      status: "found";
      trip: TripSummary;
      score: TripScore;
      factors: ReturnType<typeof deductionsFor>;
      /** Every located sample's position in order, which the share card draws. */
      route: readonly Position[];
      /** The wall-clock time of the read, which "Today" and "Yesterday" count from. */
      readAt: number;
    }
  | { status: "not-found" }
  | { status: "failed"; message: string };

/**
 * Reads one trip by the id in its link and scores it from its samples. A string that is not a
 * trip id, or an id no trip has, is `not-found`. An open trip is scored as recorded so far, as
 * the legacy detail does. Synchronous; the trip screen calls it once when it opens.
 */
export function loadTripDetail(id: string): TripDetail {
  if (!isTripId(id)) return { status: "not-found" };
  const storage = openTripStorage();
  if (!storage.ok) return { status: "failed", message: storage.message };
  const read = storage.value.readTrip(id);
  if (!read.ok) return { status: "failed", message: read.message };
  if (read.value === null) return { status: "not-found" };
  const { summary, input } = read.value;
  const score = scoreTrip(input);
  return {
    status: "found",
    trip: summary,
    score,
    factors: score.kind === "scored" ? deductionsFor(input, score) : [],
    route: input.samples.flatMap(({ position }) => position ?? []),
    readAt: Date.now(),
  };
}
