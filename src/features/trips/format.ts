import type { TripPlaces, TripSummary } from "@/features/drive";
import type { Miles } from "@/features/location";
import type { Deduction, TripMetrics } from "@/features/score";
import type { MetricTile } from "@/ui/MetricTiles";

/*
 * How the Trips list and the trip screen word their numbers, ported from the legacy
 * utils/scoreDisplayUtils.ts and screens/TripsScreen.tsx with the same copy.
 */

/**
 * Where a trip started and ended, joined by " → ": one name when both ends are the same place or
 * only one end has a name, and "Unknown route" with none, which is also what shows while the
 * names are still being looked up (utils/tripPlaces.ts formatTripTitle, hooks/useTripTitles.ts).
 * The legacy fallback to a stored road name is left out: this app never stores one.
 */
function placesTitle(places: TripPlaces) {
  if (places.status === "pending") return "Unknown route";
  const { start, end } = places;
  if (start !== null && end !== null) return start === end ? start : `${start} → ${end}`;
  return start ?? end ?? "Unknown route";
}

/** "Current Trip" while it is open, then the title its place names make. */
export function tripTitle(trip: TripSummary) {
  return trip.status === "open" ? "Current Trip" : placesTitle(trip.places);
}

/**
 * "Today, 8:12 AM", "Yesterday, 5:48 PM", "Tue, 5:48 PM" within the week, "Oct 12" this year and
 * "Oct 12, 2025" before, as the legacy list dates a trip (scoreDisplayUtils.ts formatTripWhen).
 */
export function formatWhen(at: number, now: Date) {
  const date = new Date(at);
  const startOfDay = (day: Date) =>
    new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  const daysAgo = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  const time = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (daysAgo === 0) return `Today, ${time}`;
  if (daysAgo === 1) return `Yesterday, ${time}`;
  if (daysAgo > 1 && daysAgo < 7)
    return `${date.toLocaleDateString(undefined, { weekday: "short" })}, ${time}`;
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

/** "Under 1 min", "12 min", "1h 5m" or "2h" (scoreDisplayUtils.ts formatDurationMinutes). */
export function formatDuration(minutes: number) {
  if (minutes < 1) return "Under 1 min";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest > 0 ? `${hours}h ${rest}m` : `${hours}h`;
}

/**
 * "2.7 mi", or "Distance unavailable" for a trip with no distance or one that rounds to zero
 * (utils/scoreDisplayUtils.ts formatDistanceMiles).
 */
export function formatDistance(distance: Miles | null) {
  return distance !== null && distance > 0 ? `${distance.toFixed(1)} mi` : "Distance unavailable";
}

/** "No safety events", "1 safety event" or "3 safety events". */
export function eventsLine(count: number) {
  return count === 0 ? "No safety events" : `${count} safety event${count === 1 ? "" : "s"}`;
}

/** One decimal and a percent sign (scoreDisplayUtils.ts formatPercent). */
export function formatPercent(value: number) {
  return `${value.toFixed(1)}%`;
}

/** "0s", "40s" or "2m 53s" (scoreDisplayUtils.ts formatDurationSeconds). */
function formatSeconds(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0s";
  const rounded = Math.round(seconds);
  if (rounded < 60) return `${rounded}s`;
  return `${Math.floor(rounded / 60)}m ${rounded % 60}s`;
}

/** The trip screen's seven stats (scoreDisplayUtils.ts getTripScoreStatRows). */
export function tripStats(metrics: TripMetrics): readonly MetricTile[] {
  return [
    {
      id: "time-over-limit",
      label: "Time over the limit",
      value:
        metrics.speedingSamples > 0 && Math.round(metrics.speedingSeconds) <= 0
          ? "Not recorded"
          : formatSeconds(metrics.speedingSeconds),
    },
    {
      id: "average-over-limit",
      label: "Average over limit",
      value: `${metrics.averageOverThreshold.toFixed(1)} mph`,
    },
    {
      id: "hard-accelerations",
      label: "Hard accelerations",
      value: String(metrics.harshAccelerations),
    },
    { id: "hard-brakes", label: "Hard brakes", value: String(metrics.harshBrakes) },
    {
      id: "high-speed-exposure",
      label: "80+ mph exposure",
      value: formatPercent(metrics.highSpeedProportion * 100),
    },
    { id: "phone-pickups", label: "Phone pickups", value: String(metrics.phonePickups) },
    { id: "left-the-app", label: "Left the app", value: String(metrics.appExits) },
  ];
}

/** Points to two decimals at most, dropping a trailing zero: "6", "0.17", "0.2" (TripsScreen.tsx formatDeductionPoints). */
export function formatPoints(points: number) {
  const rounded = Math.round(points * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/, "");
}

/** The deduction's clock time, or "Other" for a loss no record explains (TripsScreen.tsx formatDeductionTime). */
export function deductionTime(deduction: Deduction) {
  if (deduction.at === null) return "Other";
  return new Date(deduction.at).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}
