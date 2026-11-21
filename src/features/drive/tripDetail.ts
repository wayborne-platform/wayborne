import type { Position } from "@/features/location";
import type { ClockTime } from "@/lib/clock";
import { deductionsFor, scoreTrip, type TripScore } from "@/features/score";
import { isTripId } from "./lifecycle";
import { openTripStorage, type TripSummary } from "./storage";

/** Where a trip was at one of its ends, and when. */
type RouteEnd = { position: Position; at: ClockTime };

/** The trip screen's data: the trip, its score, and each displayed group with its deductions. */
export type TripDetail =
  | {
      status: "found";
      trip: TripSummary;
      score: TripScore;
      factors: ReturnType<typeof deductionsFor>;
      /** Every located sample's position in order, which the share card and the trip map draw. */
      route: readonly Position[];
      /**
       * The first and last located samples with when they were taken, where the trip map puts its
       * start and end badges (utils/tripPlaces.ts tripEndpointFixes). Null with no located sample.
       */
      ends: { start: RouteEnd; end: RouteEnd } | null;
      /** The wall-clock time of the read, which "Today" and "Yesterday" count from. */
      readAt: number;
    }
  | { status: "not-found" }
  | { status: "failed"; message: string };

/**
 * Reads one trip by the id in its link and scores it from its samples. A string that is not a
 * trip id, or an id no trip has, is `not-found`. An open trip is scored as recorded so far, as
 * the legacy detail does. Synchronous; the trip screen and the trip map call it once
 * when they open.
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
  const located = input.samples.flatMap(({ position, at }) => (position ? [{ position, at }] : []));
  const start = located[0];
  const end = located.at(-1);
  return {
    status: "found",
    trip: summary,
    score,
    factors: score.kind === "scored" ? deductionsFor(input, score) : [],
    route: located.map(({ position }) => position),
    ends: start && end ? { start, end } : null,
    readAt: Date.now(),
  };
}
