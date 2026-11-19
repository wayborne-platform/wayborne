import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import {
  recentTripLimit,
  retryTripList,
  type TripSummary,
  tripDurationMinutes,
  useTripList,
} from "@/features/drive";
import { Icon } from "@/ui/Icon";
import { ScoreChip } from "@/ui/ScoreChip";
import { Screen, ScreenTitle } from "@/ui/Screen";
import { eventsLine, formatDistance, formatDuration, formatWhen, tripTitle } from "./format";
import { StateMessage } from "./StateMessage";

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
 * One trip as a button that opens its trip screen, read by screen readers with the legacy label
 * "Open <title> trip details". It shows the score chip, the title from its place names ("Current
 * Trip" while open, scored so far as the legacy list does), when, how long and how far ("Distance
 * unavailable" without location), and the events line, which turns red only when there are
 * events and the score is under 90. `today` is the wall-clock time the list was read, which
 * "Today" and "Yesterday" count from. Each line has its own testID for scenarios.
 */
function TripRow({ trip, index, today }: { trip: TripSummary; index: number; today: number }) {
  const title = tripTitle(trip);
  const facts = [
    formatWhen(trip.startedAt, new Date(today)),
    formatDuration(tripDurationMinutes(trip)),
    formatDistance(trip.distance),
  ];
  const { score } = trip;
  const testID = `trips-row-${index}`;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`Open ${title} trip details`}
      onPress={() => router.push({ pathname: "/trip/[id]", params: { id: trip.id } })}
      className={`min-h-19 flex-row items-center gap-3.5 border-border py-3.5 active:opacity-60 ${index > 0 ? "border-t-hairline" : ""}`}
    >
      {score.kind === "scored" ? (
        <ScoreChip testID={`${testID}-score`} score={score.score} band={score.band.name} />
      ) : null}
      <View className="min-w-0 flex-1">
        <Text
          testID={`${testID}-title`}
          numberOfLines={1}
          className="text-headline font-semibold text-text"
        >
          {title}
        </Text>
        <Text
          testID={`${testID}-facts`}
          numberOfLines={1}
          className="mt-0.5 text-caption tabular-nums text-text-secondary"
        >
          {facts.join(" · ")}
        </Text>
        {score.kind === "scored" ? (
          <Text
            testID={`${testID}-events`}
            numberOfLines={1}
            className={`mt-0.5 text-caption font-medium ${score.eventCount > 0 && score.score < 90 ? "text-error-text-well" : "text-text-secondary"}`}
          >
            {eventsLine(score.eventCount)}
          </Text>
        ) : null}
      </View>
      <Icon name="chevron-right" className="text-icon-sm text-text-muted" />
    </Pressable>
  );
}
