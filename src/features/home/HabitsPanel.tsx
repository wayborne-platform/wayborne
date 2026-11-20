import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { type HabitKey, type HabitTrend, habitTrendMinTrips } from "@/features/score";
import { Icon, type IconName } from "@/ui/Icon";
import { SectionHeading } from "@/ui/SectionHeading";

const habitIcons = {
  speed: "speedometer",
  acceleration: "car-shift-pattern",
  braking: "car-brake-hold",
  focus: "cellphone-off",
  cornering: "steering",
} as const satisfies Record<HabitKey, IconName>;

/** The trend header's icon, colour and title (components/DrivingHabits.tsx TREND_CONTENT). */
const trendContent = {
  building: {
    label: "Building your baseline",
    icon: "chart-timeline-variant",
    className: "text-text-secondary",
  },
  improving: { label: "Habits are improving", icon: "trending-up", className: "text-success" },
  steady: {
    label: "Habits are holding steady",
    icon: "trending-neutral",
    className: "text-primary",
  },
  "needs-attention": {
    label: "Risk is trending upward",
    icon: "trending-down",
    className: "text-error",
  },
} as const satisfies Record<
  HabitTrend["trend"]["kind"],
  { label: string; icon: IconName; className: string }
>;

/** The line under the trend title. */
function trendDetail(trend: HabitTrend["trend"]) {
  if (trend.kind === "building") return `${habitTrendMinTrips} scored trips unlock a direction.`;
  if (trend.delta === 0) return "Level with earlier trips.";
  return `${trend.delta > 0 ? "Up" : "Down"} ${Math.abs(trend.delta)} percentage points on earlier trips.`;
}

/**
 * A chart column's date: "Today" only when the trip really was today, else month/day
 * (components/DrivingHabits.tsx formatProgressDate). `today` is a wall-clock time.
 */
function progressDate(startedAt: number, today: number) {
  const date = new Date(startedAt);
  const now = new Date(today);
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  return sameDay ? "Today" : `${date.getMonth() + 1}/${date.getDate()}`;
}

/**
 * Home's driving habits (legacy components/DrivingHabits.tsx DrivingHabitsOverview): the trend
 * over the last seven trips, a column per trip of its good share, a bar per habit of the trips
 * where it was good, and a link to the Trips tab. `habits` is null while trips load, when the
 * panel says it is reading them. `today` is the wall-clock time the trips were read.
 */
export function HabitsPanel({ habits, today }: { habits: HabitTrend | null; today: number }) {
  const hasTrips = habits !== null && habits.tripCount > 0;
  return (
    <View testID="home-habits" className="mt-section">
      <View className="mb-2.5 flex-row items-end justify-between">
        <SectionHeading
          testID="home-habits-heading"
          title="Driving habits"
          subtitle="Good and dangerous patterns from recent trips"
          className="min-w-0 flex-1"
        />
        {hasTrips ? (
          <Text
            testID="home-habits-trip-count"
            className="mb-0.5 text-caption font-semibold text-text-secondary"
          >
            {habits.tripCount} trip{habits.tripCount === 1 ? "" : "s"}
          </Text>
        ) : null}
      </View>
      <View className={`rounded-panel bg-card p-4 shadow-raised ${hasTrips ? "pb-0" : ""}`}>
        {habits === null ? (
          <View className="min-h-42.5 items-center justify-center gap-2.5">
            <Icon name="progress-clock" className="text-icon-lg text-primary" />
            <Text className="text-caption text-text-secondary">Reading recent trip habits...</Text>
          </View>
        ) : !hasTrips ? (
          <View testID="home-habits-empty" className="flex-row items-start gap-3">
            <View className="size-9 items-center justify-center rounded-tile bg-primary-tint">
              <Icon name="chart-timeline-variant" className="text-icon-sm text-primary" />
            </View>
            <View className="min-w-0 flex-1">
              <Text className="text-row font-semibold text-text">
                Your habit trend starts after a drive
              </Text>
              <Text className="mt-0.5 text-caption text-text-secondary">
                Wayborne will compare good and dangerous patterns across your scored trips.
              </Text>
            </View>
          </View>
        ) : (
          <Trend habits={habits} today={today} />
        )}
        {hasTrips ? (
          <Pressable
            testID="home-habits-review"
            accessibilityRole="button"
            accessibilityLabel="Open trip habit details"
            onPress={() => router.navigate("/trips")}
            className="mt-4 h-12 flex-row items-center justify-center gap-0.5 border-t-hairline border-border active:opacity-60"
          >
            <Text className="text-body font-semibold text-primary">Review habits by trip</Text>
            <Icon name="chevron-right" className="text-icon-sm text-primary" />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** The trend header, the per-trip chart, and the per-habit bars. */
function Trend({ habits, today }: { habits: HabitTrend; today: number }) {
  const content = trendContent[habits.trend.kind];
  const detail = trendDetail(habits.trend);
  return (
    <>
      <View
        testID="home-habits-trend"
        accessible
        accessibilityLabel={`${content.label}. ${detail}`}
        className="flex-row items-center"
      >
        <View className="mr-3 size-10 items-center justify-center rounded-full bg-card shadow-raised">
          <Icon name={content.icon} className={`text-icon-trend ${content.className}`} />
        </View>
        <View className="flex-1">
          <Text className="text-headline font-semibold text-text">{content.label}</Text>
          <Text className="mt-px text-caption text-text-secondary">{detail}</Text>
        </View>
      </View>
      <Text className="mt-5 mb-2.5 text-caption text-text-secondary">
        Good habits as a share of each trip
      </Text>
      <View className="h-habit-chart flex-row items-end justify-around">
        {habits.points.map((point, index) => {
          const latest = index === habits.points.length - 1;
          const date = progressDate(point.startedAt, today);
          const total = point.goodCount + point.dangerousCount;
          return (
            <View
              key={`${point.startedAt}-${index}`}
              testID={`home-habit-column-${index}`}
              accessible
              accessibilityLabel={`${date}: ${point.goodCount} of ${total} habits good, ${point.safeRate} percent.`}
              className="h-full flex-1 items-center"
            >
              <Text
                className={`h-4 text-micro font-semibold tabular-nums ${latest ? "text-text" : "text-text-secondary"}`}
              >
                {point.goodCount}/{total}
              </Text>
              <View className="w-5 flex-1 justify-end overflow-hidden rounded-bar bg-surface shadow-inset">
                {/* An 8% floor keeps a 0% trip's bar under its date. */}
                <View
                  className="w-full rounded-bar bg-success"
                  style={{ height: `${Math.max(point.safeRate, 8)}%` }}
                />
              </View>
              <Text
                className={`mt-1.5 h-4 text-micro font-medium tabular-nums ${latest ? "text-primary" : "text-text-secondary"}`}
              >
                {date}
              </Text>
            </View>
          );
        })}
      </View>
      <View className="mt-5 border-t-hairline border-border" />
      <Text className="mt-5 mb-2.5 text-caption text-text-secondary">
        Each habit across these trips
      </Text>
      <View className="gap-3.5">
        {habits.rows.map((row) => (
          <View
            key={row.key}
            testID={`home-habit-${row.key}`}
            accessible
            accessibilityLabel={`${row.label}: good on ${row.good} and dangerous on ${row.dangerous} of ${row.tripCount} trips that measured it.`}
            className="gap-2"
          >
            <View className="flex-row items-center gap-2.5">
              <Icon name={habitIcons[row.key]} className="text-icon-xs text-text-secondary" />
              <Text numberOfLines={1} className="min-w-0 flex-1 text-body text-text">
                {row.label}
              </Text>
              <Text
                className={`text-body font-semibold tabular-nums ${row.good * 2 < row.tripCount ? "text-error-text" : "text-text"}`}
              >
                {row.good} of {row.tripCount} good
              </Text>
            </View>
            <View className="h-1.5 flex-row overflow-hidden rounded-track bg-surface shadow-inset">
              <View
                className="bg-success"
                style={{ width: `${row.tripCount > 0 ? (row.good / row.tripCount) * 100 : 0}%` }}
              />
            </View>
          </View>
        ))}
      </View>
    </>
  );
}
