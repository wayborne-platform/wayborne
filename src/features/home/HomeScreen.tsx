import { Text, View } from "react-native";
import { Icon } from "@/ui/Icon";
import { Screen, ScreenTitle } from "@/ui/Screen";
import { SectionHeading } from "@/ui/SectionHeading";

const metrics = ["Speed", "Smooth driving", "Braking", "Awareness"] as const;

/**
 * The Home tab for a new driver: the score dial waiting for a first drive, the four score metrics
 * with no values yet, and the empty driving habits panel. Rendered by the `app/index.tsx` route.
 */
export function HomeScreen() {
  return (
    <Screen testID="home-screen">
      <View className="pt-2 pb-1">
        <ScreenTitle testID="home-title">Home</ScreenTitle>
      </View>
      <View className="items-center pt-4">
        <PendingScoreDial />
        <Text
          testID="home-score-summary"
          className="mt-4.5 text-center text-row font-semibold text-text"
        >
          Your score shows up after your first drive.
        </Text>
      </View>
      <MetricPanel />
      <View testID="home-habits" className="mt-section">
        <SectionHeading
          testID="home-habits-heading"
          title="Driving habits"
          subtitle="Good and dangerous patterns from recent trips"
          className="mb-2.5"
        />
        <View className="flex-row items-start gap-3 rounded-panel bg-card p-4 shadow-raised">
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
      </View>
    </Screen>
  );
}

/**
 * The score dial before any scored trip: a raised disc, an empty carved groove, and a raised puck
 * holding a car icon over "--".
 */
function PendingScoreDial() {
  return (
    <View
      testID="home-score-dial"
      accessible
      accessibilityLabel="Safety score, pending"
      className="size-dial items-center justify-center rounded-full bg-card shadow-raised"
    >
      <View className="size-dial-groove items-center justify-center rounded-full bg-groove shadow-inset">
        <View className="size-dial-puck items-center justify-center rounded-full bg-card shadow-raised">
          <Icon name="car-info" className="text-icon-dial text-text-muted" />
          <Text className="text-value-lg tabular-nums text-text-secondary">--</Text>
        </View>
      </View>
    </View>
  );
}

/** The four score metrics in one raised panel, two by two, split by hairlines. No values yet. */
function MetricPanel() {
  return (
    <View
      testID="home-metrics"
      className="mt-5 flex-row flex-wrap overflow-hidden rounded-panel-lg bg-card shadow-raised"
    >
      {metrics.map((label, index) => (
        <View
          key={label}
          accessible
          accessibilityLabel={`${label} Pending`}
          className={`w-1/2 border-border px-panel pt-3 pb-3.5 ${index % 2 === 1 ? "border-l-hairline" : ""} ${index >= 2 ? "border-t-hairline" : ""}`}
        >
          <Text numberOfLines={1} className="text-caption font-semibold text-text-secondary">
            {label}
          </Text>
          <Text className="mt-0.5 text-value-lg tabular-nums text-text-muted">--</Text>
          <View className="mt-2.5 h-1.5 overflow-hidden rounded-track bg-surface shadow-inset" />
        </View>
      ))}
    </View>
  );
}
