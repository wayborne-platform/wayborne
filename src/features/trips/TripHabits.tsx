import { Text, View } from "react-native";
import type { Habit, HabitKey, TripScore } from "@/features/score";
import { Icon, type IconName } from "@/ui/Icon";

const habitIcons = {
  speed: "speedometer",
  acceleration: "car-shift-pattern",
  braking: "car-brake-hold",
  focus: "cellphone-off",
  cornering: "steering",
} as const satisfies Record<HabitKey, IconName>;

/**
 * The trip screen's habits panel (legacy components/DrivingHabits.tsx TripDrivingHabits): good
 * and dangerous counts, the good share of the habits measured, then each habit under "Good
 * habits" or "Dangerous habits". The group heading carries good or dangerous, so icons stay
 * neutral and colour is never the only signal.
 */
export function TripHabits({
  habits,
}: {
  habits: Extract<TripScore, { kind: "scored" }>["habits"];
}) {
  if (habits.assessments.length === 0)
    return (
      <View
        testID="trip-habits"
        className="min-h-20.5 flex-row items-center gap-2.5 rounded-panel bg-card p-4 shadow-raised"
      >
        <Icon name="chart-box-outline" className="text-icon-lg text-text-secondary" />
        <Text className="flex-1 text-body text-text-secondary">
          This trip does not contain enough telemetry to classify driving habits.
        </Text>
      </View>
    );
  const risky = habits.dangerous.length > 0;
  return (
    <View testID="trip-habits" className="rounded-panel bg-card p-4 shadow-raised">
      <View
        testID="trip-habits-summary"
        accessible
        accessibilityLabel={`${habits.good.length} good and ${habits.dangerous.length} dangerous habits, ${habits.safeRate} percent of the ${habits.assessments.length} habits measured on this trip were good.`}
        className="mb-4 flex-row items-center"
      >
        <Count value={habits.good.length} label="Good" className="text-success-text" />
        <View className="mx-2.25 h-8.5 w-px bg-border" />
        <Count value={habits.dangerous.length} label="Dangerous" className="text-error-text" />
        <View
          className={`ml-auto min-w-24 items-center rounded-button px-2.75 py-2 ${risky ? "bg-warning-tint" : "bg-success-tint"}`}
        >
          <Text
            className={`text-value font-bold tabular-nums ${risky ? "text-warning-text" : "text-success-text"}`}
          >
            {habits.safeRate}%
          </Text>
          <Text className="text-micro font-semibold text-text-secondary">
            of {habits.assessments.length} measured
          </Text>
        </View>
      </View>
      <HabitGroup title="Good habits" habits={habits.good} className="text-success-text" />
      <HabitGroup title="Dangerous habits" habits={habits.dangerous} className="text-error-text" />
    </View>
  );
}

function Count({ value, label, className }: { value: number; label: string; className: string }) {
  return (
    <View className="min-w-13.5 items-center">
      <Text className={`text-value-lg tabular-nums ${className}`}>{value}</Text>
      <Text className="text-small font-semibold text-text-secondary">{label}</Text>
    </View>
  );
}

/** A titled group of habit rows, or nothing when the group is empty. */
function HabitGroup({
  title,
  habits,
  className,
}: {
  title: string;
  habits: readonly Habit[];
  className: string;
}) {
  if (habits.length === 0) return null;
  return (
    <View className="mt-2">
      <Text className={`mb-1 text-caption font-semibold ${className}`}>{title}</Text>
      {habits.map((habit) => (
        <View
          key={habit.key}
          testID={`trip-habit-${habit.key}`}
          accessible
          accessibilityLabel={`${title}: ${habit.label}. ${habit.detail}`}
          className="flex-row items-center py-2"
        >
          <View className="mr-3 size-9 items-center justify-center rounded-full bg-card shadow-raised">
            <Icon name={habitIcons[habit.key]} className="text-icon-sm text-text-secondary" />
          </View>
          <View className="min-w-0 flex-1">
            <Text className="text-body font-semibold text-text">{habit.label}</Text>
            <Text className="mt-px text-caption text-text-secondary">{habit.detail}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}
