import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { useAdapter } from "@/features/adapter";
import { CheckEngineButton } from "@/features/diagnostics";
import { retryTripList, type TripSummary, useTripList } from "@/features/drive";
import type { FactorKey, HabitTrend, RollingScore } from "@/features/score";
import { openCarSetup } from "@/features/setup";
import { formatWhen, tripTitle } from "@/features/trips";
import { bandStyles } from "@/ui/band";
import { HeaderIconButton } from "@/ui/HeaderIconButton";
import { Icon } from "@/ui/Icon";
import { PillButton } from "@/ui/PillButton";
import { ScoreDial } from "@/ui/ScoreDial";
import { Screen, ScreenTitle } from "@/ui/Screen";
import { HabitsPanel } from "./HabitsPanel";

/** The four groups in display order, labelled as the tiles show them (constants/scoring.ts). */
const metrics = [
  { key: "speed", label: "Speed" },
  { key: "smoothDriving", label: "Smooth driving" },
  { key: "braking", label: "Braking" },
  { key: "awareness", label: "Awareness" },
] as const satisfies readonly { key: FactorKey; label: string }[];

/** What the habits panel shows when trips could not be read: its empty state, as the legacy Home does. */
const emptyHabits: HabitTrend = { tripCount: 0, points: [], rows: [], trend: { kind: "building" } };

/** How many trips Home lists, open or ended (services/dashboardCache.ts). */
const recentTripCount = 2;

/**
 * The Home tab: the title with the set up car, check engine and Settings buttons, the rolling
 * safety score with its band, the summary and tip lines, the four group tiles, the two newest
 * trips, and the driving habits panel. It only reads what the recorder keeps up to date, so a
 * trip that ends shows here without a refresh. With no trip in the last 30 days it is the
 * first-run Home, which offers "Set up your car" while no adapter is saved. The set up car
 * button, "Set up your car" and the codes sheet's "Set up adapter" open car setup as a rerun.
 * Rendered by the `app/index.tsx` route.
 */
export function HomeScreen() {
  const list = useTripList();
  const rolling = list.status === "loaded" ? list.rolling : null;
  const paired = useAdapter((adapter) => adapter.saved !== null);
  return (
    <Screen testID="home-screen">
      <View className="-mr-0.75 flex-row items-start justify-between gap-2 pt-2 pb-1">
        <View className="min-w-0 flex-1">
          <ScreenTitle testID="home-title">Home</ScreenTitle>
        </View>
        <View className="flex-row items-center pt-0.5">
          <HeaderIconButton
            testID="home-setup-car"
            icon="car-cog"
            accessibilityLabel="Set up car"
            onPress={openCarSetup}
          />
          <CheckEngineButton onSetUpAdapter={openCarSetup} />
          <HeaderIconButton
            testID="home-settings"
            icon="cog-outline"
            accessibilityLabel="Settings"
            onPress={() => router.push("/settings")}
          />
        </View>
      </View>
      {list.status === "failed" ? (
        <Pressable
          testID="home-score"
          accessibilityRole="button"
          onPress={retryTripList}
          className="items-center pt-2 active:opacity-85"
        >
          <ScoreDial
            testID="home-score-dial"
            title="Safety score"
            size="lg"
            score={null}
            pendingIcon="alert-circle-outline"
          />
          <Summary text="Score unavailable. Tap to try again." tip={null} />
        </Pressable>
      ) : rolling === null || rolling.kind === "none" ? (
        <View testID="home-score" className="items-center pt-2">
          <ScoreDial
            testID="home-score-dial"
            title="Safety score"
            size="lg"
            score={null}
            pendingIcon={rolling === null ? "progress-clock" : "car-info"}
          />
          <Summary
            text={
              rolling === null
                ? "Updating your safety score..."
                : "Your score shows up after your first drive."
            }
            tip={null}
          />
          {rolling !== null && !paired ? (
            <View className="mt-5 min-w-55 flex-row">
              <PillButton
                testID="home-setup-your-car"
                label="Set up your car"
                icon="car-cog"
                variant="accent"
                onPress={openCarSetup}
              />
            </View>
          ) : null}
        </View>
      ) : (
        <View testID="home-score" className="items-center pt-2">
          <ScoreDial
            testID="home-score-dial"
            title="Safety score"
            size="lg"
            score={rolling.score}
            band={rolling.band}
          />
          <Summary text={rolling.summary} tip={rolling.tip} />
        </View>
      )}
      <MetricPanel rolling={rolling} unavailable={list.status === "failed"} />
      {list.status === "loaded" && list.trips.length > 0 ? (
        <RecentTrips trips={list.trips.slice(0, recentTripCount)} today={list.readAt} />
      ) : null}
      <HabitsPanel
        habits={
          list.status === "loading" ? null : list.status === "loaded" ? list.habits : emptyHabits
        }
        today={list.status === "loaded" ? list.readAt : 0}
      />
    </Screen>
  );
}

/** The line under the dial, and the weakest group's tip under it when there is one. */
function Summary({ text, tip }: { text: string; tip: string | null }) {
  return (
    <>
      <Text
        testID="home-score-summary"
        className="mt-4.5 text-center text-row font-semibold text-text"
      >
        {text}
      </Text>
      {tip === null ? null : (
        <Text testID="home-score-tip" className="mt-1 text-center text-body text-text-secondary">
          {tip}
        </Text>
      )}
    </>
  );
}

/**
 * The four groups in one raised panel, two by two, split by hairlines: the score over a bar in
 * its band colour, at least 4% wide. Only the weakest group's number is coloured. Without a score
 * the values are "--" and screen readers hear "Pending", or "Unavailable" after a failed read.
 */
function MetricPanel({
  rolling,
  unavailable,
}: {
  rolling: RollingScore | null;
  unavailable: boolean;
}) {
  const scored = rolling?.kind === "scored" ? rolling : null;
  return (
    <View
      testID="home-metrics"
      className="mt-5 flex-row flex-wrap overflow-hidden rounded-panel-lg bg-card shadow-raised"
    >
      {metrics.map(({ key, label }, index) => {
        const factor = scored?.factors.find((candidate) => candidate.key === key) ?? null;
        const weakest = scored?.weakest === key;
        return (
          <View
            key={key}
            testID={`home-metric-${key}`}
            accessible
            accessibilityLabel={`${label} ${factor?.score ?? (unavailable ? "Unavailable" : "Pending")}`}
            className={`w-1/2 border-border px-panel pt-3 pb-3.5 ${index % 2 === 1 ? "border-l-hairline" : ""} ${index >= 2 ? "border-t-hairline" : ""}`}
          >
            <Text numberOfLines={1} className="text-caption font-semibold text-text-secondary">
              {label}
            </Text>
            <Text
              className={`mt-0.5 text-value-lg tabular-nums ${factor === null ? "text-text-muted" : weakest ? "text-error-text" : "text-text"}`}
            >
              {factor?.score ?? "--"}
            </Text>
            <View className="mt-2.5 h-1.5 overflow-hidden rounded-track bg-surface shadow-inset">
              {factor === null ? null : (
                <View
                  className={`h-1.5 rounded-track ${bandStyles[factor.band.name].bar}`}
                  style={{ width: `${Math.max(4, factor.score)}%` }}
                />
              )}
            </View>
          </View>
        );
      })}
    </View>
  );
}

/**
 * A trip's length as Home words it: whole minutes rounded down, seconds under a minute, and
 * "Ongoing" while it is open (screens/HomeScreen.tsx formatTripDuration). The Trips list rounds
 * instead, so a 3 min 57 s trip reads "3 min" here and "4 min" there, as in the legacy app.
 */
function homeDuration(trip: TripSummary) {
  if (trip.status === "open") return "Ongoing";
  const ms = trip.endedAt - trip.startedAt;
  if (ms < 0) return "Unknown";
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return `${Math.floor(ms / 1000)} sec`;
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/**
 * Home's events text: "No events", "1 event" or "3 events", counting the trip's clustered speeding
 * pins only, as the legacy Home did (HomeScreen.tsx, services/dashboardCache.ts badEventsCounts),
 * even where the Trips row counts more events.
 */
function homeEvents(trip: TripSummary) {
  const count = trip.score.kind === "scored" ? trip.score.speedingEvents : 0;
  return count > 0 ? `${count} event${count > 1 ? "s" : ""}` : "No events";
}

/**
 * The newest trips under "Recent trips", with "All trips" opening the Trips tab. Each row opens
 * that trip's map, as the legacy row did, reads "Open <title> trip map", and shows its events
 * text in red, or "No events" in green. `today` is the wall-clock time the trips were read, which
 * "Today" counts from.
 */
function RecentTrips({ trips, today }: { trips: readonly TripSummary[]; today: number }) {
  return (
    <View testID="home-recent-trips" className="mt-7">
      <View className="mb-1 flex-row items-baseline justify-between">
        <Text accessibilityRole="header" className="text-section text-text">
          Recent trips
        </Text>
        <Pressable
          testID="home-all-trips"
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => router.navigate("/trips")}
          className="active:opacity-60"
        >
          <Text className="text-body font-semibold text-primary">All trips</Text>
        </Pressable>
      </View>
      {trips.map((trip, index) => {
        const title = tripTitle(trip);
        const testID = `home-recent-trip-${index}`;
        return (
          <Pressable
            key={trip.id}
            testID={testID}
            accessibilityRole="button"
            accessibilityLabel={`Open ${title} trip map`}
            onPress={() => router.push({ pathname: "/trip/[id]/map", params: { id: trip.id } })}
            className={`min-h-16 flex-row items-center gap-3 border-border py-3 active:opacity-60 ${index > 0 ? "border-t-hairline" : ""}`}
          >
            <View className="min-w-0 flex-1">
              <Text
                testID={`${testID}-title`}
                numberOfLines={1}
                className="text-row font-semibold text-text"
              >
                {title}
              </Text>
              <Text
                testID={`${testID}-facts`}
                className="mt-0.5 text-caption tabular-nums text-text-secondary"
              >
                {formatWhen(trip.startedAt, new Date(today))} · {homeDuration(trip)}
              </Text>
            </View>
            <Text
              testID={`${testID}-events`}
              className={`text-caption font-semibold tabular-nums ${trip.score.kind === "scored" && trip.score.speedingEvents > 0 ? "text-error-text" : "text-success-text"}`}
            >
              {homeEvents(trip)}
            </Text>
            <Icon name="chevron-right" className="text-icon-sm text-text-muted" />
          </Pressable>
        );
      })}
    </View>
  );
}
