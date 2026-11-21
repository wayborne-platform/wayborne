import { router } from "expo-router";
import { useState } from "react";
import { Animated, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { type Mph, toSpeedingThreshold } from "@/features/score";
import { useOnRemoved } from "@/lib/useOnRemoved";
import { useSlideIn } from "@/lib/useSlideIn";
import { Icon, type IconName } from "@/ui/Icon";
import { BackgroundMonitoringCard } from "./BackgroundMonitoringCard";
import { type Appearance, setAppearance, setSpeedingThreshold, useSettings } from "./store";
import { TripDataSection } from "./TripDataSection";

/** A View that takes an animated style, for the card's slide. */
const AnimatedView = Animated.createAnimatedComponent(View);

/** The Appearance options in legacy order, with their legacy icons. */
const appearanceOptions = [
  { value: "light", label: "Light", icon: "white-balance-sunny" },
  { value: "dark", label: "Dark", icon: "weather-night" },
  { value: "system", label: "System", icon: "theme-light-dark" },
] as const satisfies readonly { value: Appearance; label: string; icon: IconName }[];

/** Back to the screen under the menu, or Home when a link opened the app on it. */
function close() {
  if (router.canGoBack()) router.back();
  else router.replace("/");
}

/**
 * The Settings menu, opened from Home's Settings button or a `/settings` link, over the screen it
 * came from, as the legacy SettingsMenu: a dimmed overlay with a centred card that slides up 50pt,
 * holding Appearance, Speeding Threshold, the Background Monitoring card and Trip data, then
 * "Done". Appearance applies at once. The
 * threshold is a draft that is saved when the menu closes, by "Done", a tap on the overlay or
 * Android back, and saving it rescores every stored trip. Rendered by `app/settings.tsx`.
 */
export function SettingsMenu() {
  const appearance = useSettings((settings) => settings.appearance);
  const saved = useSettings((settings) => settings.speedingThreshold);
  const [threshold, setThreshold] = useState(saved);
  useOnRemoved(() => setSpeedingThreshold(threshold));
  const offset = useSlideIn(50);
  return (
    <View testID="settings-screen" className="flex-1 items-center justify-center bg-scrim">
      <Pressable
        testID="settings-backdrop"
        accessibilityRole="button"
        accessibilityLabel="Close settings"
        onPress={close}
        className="absolute inset-0"
      />
      <AnimatedView
        testID="settings-menu"
        style={{ transform: [{ translateY: offset }] }}
        className="max-h-4/5 w-49/50 rounded-dialog bg-card p-5 shadow-dialog"
      >
        <ScrollView className="grow" contentContainerClassName="pb-5" bounces={false}>
          <View className="mb-5">
            <SettingLabel>Appearance</SettingLabel>
            <AppearanceControl value={appearance} />
          </View>
          <View className="mb-5">
            <SettingLabel>Speeding Threshold</SettingLabel>
            <ThresholdStepper value={threshold} onChange={setThreshold} />
          </View>
          <BackgroundMonitoringCard />
          <TripDataSection />
          <Pressable
            testID="settings-done"
            accessibilityRole="button"
            onPress={close}
            className="mt-2.5 self-center px-5 py-2.5"
          >
            <Text className="text-action text-primary">Done</Text>
          </Pressable>
        </ScrollView>
      </AnimatedView>
    </View>
  );
}

/** A setting's centred title, announced as a header. */
function SettingLabel({ children }: { children: string }) {
  return (
    <Text accessibilityRole="header" className="mb-3.75 text-center text-row font-medium text-text">
      {children}
    </Text>
  );
}

/**
 * The legacy segmented control (Neo.tsx NeoSegmented): a carved track with the chosen option on a
 * raised chip. Screen readers hear a radio group whose value is the chosen option.
 */
function AppearanceControl({ value }: { value: Appearance }) {
  const chosen = appearanceOptions.find((option) => option.value === value);
  return (
    <View
      testID="settings-appearance"
      accessibilityRole="radiogroup"
      accessibilityLabel="Appearance"
      accessibilityValue={{ text: chosen?.label }}
      className="flex-row gap-0.5 rounded-tile bg-surface p-0.5 shadow-inset"
    >
      {appearanceOptions.map((option) => {
        const active = option.value === value;
        const tint = active ? "text-text" : "text-text-secondary";
        return (
          <Pressable
            key={option.value}
            testID={`settings-appearance-${option.value}`}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ checked: active }}
            hitSlop={{ top: 7, bottom: 7 }}
            onPress={() => setAppearance(option.value)}
            className={`flex-1 flex-row items-center justify-center gap-1.5 rounded-chip py-1.75 ${active ? "bg-card shadow-raised" : ""}`}
          >
            <Icon name={option.icon} className={`text-icon-2xs ${tint}`} />
            <Text className={`text-caption font-semibold ${tint}`}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * Minus, the value in a carved field, and plus, as the legacy stepper: steps of 1 mph, never
 * below 0, no maximum. Typing a number sets it; anything that is not a number reads as 0.
 */
function ThresholdStepper({ value, onChange }: { value: Mph; onChange: (next: Mph) => void }) {
  const set = (next: number) => onChange(toSpeedingThreshold(Math.max(0, next)) ?? value);
  return (
    <View className="flex-row items-center justify-center">
      <StepButton
        testID="settings-threshold-decrease"
        icon="minus"
        accessibilityLabel="Decrease speeding threshold"
        onPress={() => set(value - 1)}
      />
      <View className="mx-3 w-19.5 flex-row items-center rounded-button bg-surface px-3.5 shadow-inset">
        <TextInput
          testID="settings-threshold"
          accessibilityLabel="Speeding threshold, mph over the limit"
          value={String(value)}
          onChangeText={(text) => {
            const typed = Number.parseInt(text, 10);
            set(Number.isNaN(typed) ? 0 : typed);
          }}
          keyboardType="number-pad"
          textAlign="center"
          className="flex-1 py-2.75 text-body text-text"
        />
      </View>
      <StepButton
        testID="settings-threshold-increase"
        icon="plus"
        accessibilityLabel="Increase speeding threshold"
        onPress={() => set(value + 1)}
      />
    </View>
  );
}

/** A raised 40pt round button with a primary icon (Neo.tsx NeoIconButton at size 40), 44pt to the touch. */
function StepButton({
  testID,
  icon,
  accessibilityLabel,
  onPress,
}: {
  testID: string;
  icon: IconName;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={2}
      onPress={onPress}
      className="size-10 items-center justify-center rounded-full bg-card shadow-raised active:scale-95"
    >
      <Icon name={icon} className="text-icon-sm text-primary" />
    </Pressable>
  );
}
