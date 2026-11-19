import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import {
  recentTripLimit,
  retryTripList,
  type TripSummary,
  tripDurationMinutes,
  useTripList,
} from "@/features/drive";
import { Icon, type IconName } from "@/ui/Icon";
import { Screen, ScreenTitle } from "@/ui/Screen";

/**
 * The Trips tab: the title, the trip count, and the recorded trips newest first, or the loading,
 * empty or error state. It only reads trips; the recorder writes them. Rendered by `app/trips.tsx`.
 */
export function TripsScreen() {
  const list = useTripList();
  return (
    <Screen testID="trips-screen">
      <View className="pt-2 pb-3">
        <ScreenTitle testID="trips-title">Trips</ScreenTitle>
        {list.status === "failed" ? null : (
          <Text
            testID="trips-subtitle"
            className="mt-0.5 text-body font-medium text-text-secondary"
          >
            {list.status === "loading" ? "Loading trip summaries..." : countLine(list.total)}
          </Text>
        )}
      </View>
      {list.status === "loading" ? (
        <StateMessage
          testID="trips-loading"
          icon="progress-clock"
          iconClassName="text-primary"
          title="Building trip summaries"
          body="Wayborne is checking recent drives for score, distance, and events."
        />
      ) : list.status === "failed" ? (
        <StateMessage
          testID="trips-error"
          icon="alert-circle-outline"
          iconClassName="text-error"
          title="Trips unavailable"
          body={list.message}
        >
          <Pressable
            testID="trips-retry"
            accessibilityRole="button"
            onPress={retryTripList}
            className="mt-4.5 min-h-11 justify-center rounded-button bg-primary px-5 shadow-accent active:opacity-80"
          >
            <Text className="text-headline font-semibold text-primary-on">Try again</Text>
          </Pressable>
        </StateMessage>
      ) : list.trips.length === 0 ? (
        <StateMessage
          testID="trips-empty"
          icon="road-variant"
          iconClassName="text-text-muted"
          title="No trips yet"
          body="Complete a Live drive to see trip summaries, scores, and coaching here."
        />
      ) : (
        <View testID="trips-list" className="pt-1">
          {list.trips.map((trip, index) => (
            <TripRow key={trip.id} trip={trip} index={index} today={list.readAt} />
          ))}
        </View>
      )}
    </Screen>
  );
}

/** The legacy subtitle: the count, or how many of them the list shows past 40. */
function countLine(total: number) {
  return total > recentTripLimit
    ? `Showing ${recentTripLimit} most recent of ${total} trips`
    : `${total} completed trip${total === 1 ? "" : "s"}`;
}

/**
 * "Today, 8:12 AM", "Yesterday, 5:48 PM", "Tue, 5:48 PM" within the week, "Oct 12" this year and
 * "Oct 12, 2025" before, as the legacy list dates a trip (scoreDisplayUtils.ts formatTripWhen).
 */
function formatWhen(at: number, now: Date) {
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

/** "Under 1 min", "12 min", "1h 5m" or "2h", as the legacy list shows a duration. */
function formatDuration(minutes: number) {
  if (minutes < 1) return "Under 1 min";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest > 0 ? `${hours}h ${rest}m` : `${hours}h`;
}

/**
 * One trip, read as one element. Trips have no place names, distance, score or events yet, so the
 * row shows the legacy fallbacks: "Unknown route" (or "Current Trip" while it is open) and
 * "Distance unavailable", and leaves out the score chip and the events line. Not tappable yet.
 * `today` is the wall-clock time the list was read, which "Today" and "Yesterday" count from.
 */
function TripRow({ trip, index, today }: { trip: TripSummary; index: number; today: number }) {
  const title = trip.status === "open" ? "Current Trip" : "Unknown route";
  const facts = [
    formatWhen(trip.startedAt, new Date(today)),
    formatDuration(tripDurationMinutes(trip)),
    "Distance unavailable",
  ];
  return (
    <View
      testID={`trips-row-${index}`}
      accessible
      accessibilityLabel={[title, ...facts].join(", ")}
      className={`min-h-19 flex-row items-center gap-3.5 border-border py-3.5 ${index > 0 ? "border-t-hairline" : ""}`}
    >
      <View className="min-w-0 flex-1">
        <Text numberOfLines={1} className="text-headline font-semibold text-text">
          {title}
        </Text>
        <Text numberOfLines={1} className="mt-0.5 text-caption tabular-nums text-text-secondary">
          {facts.join(" · ")}
        </Text>
      </View>
    </View>
  );
}

/** A centred list state: an icon, a title, a message, and an optional action under them. */
function StateMessage({
  testID,
  icon,
  iconClassName,
  title,
  body,
  children = null,
}: {
  testID: string;
  icon: IconName;
  iconClassName: string;
  title: string;
  body: string;
  children?: ReactNode;
}) {
  return (
    <View testID={testID} className="flex-1 items-center justify-center px-3">
      <Icon name={icon} className={`text-icon-state ${iconClassName}`} />
      <Text className="mt-3.5 text-center text-value font-semibold text-text">{title}</Text>
      <Text className="mt-2 text-center text-message text-text-secondary">{body}</Text>
      {children}
    </View>
  );
}
