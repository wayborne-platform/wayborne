import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { TipGlyph, type TipGlyphKind } from "./SetupHero";

/*
 * Car setup's own controls (legacy CarSetupWizard.tsx button, card and tip helpers), on the
 * redesigned surfaces: raised cards, accent and raised buttons, and inset tip tiles.
 */

const buttonLooks = {
  primary: { box: "bg-primary shadow-accent", text: "text-primary-on" },
  secondary: { box: "bg-card shadow-raised", text: "text-text" },
} as const;

/**
 * A wizard button: 48pt high, 14pt corners, the accent fill for a step's one primary action and a
 * raised card for the rest. Disabled, it dims to half and takes no presses.
 */
export function WizardButton({
  testID,
  label,
  look,
  disabled = false,
  onPress,
}: {
  testID: string;
  label: string;
  look: keyof typeof buttonLooks;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { box, text } = buttonLooks[look];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className={`min-h-12 items-center justify-center rounded-button px-4 py-3.5 active:opacity-85 ${box} ${disabled ? "opacity-50" : ""}`}
    >
      <Text className={`text-center text-body font-semibold ${text}`}>{label}</Text>
    </Pressable>
  );
}

/**
 * A raised card with a title and a detail line, read as one "title. detail" by screen readers.
 * `children` go under the detail, such as a permission's button.
 */
export function WizardCard({
  testID,
  title,
  detail,
  children = null,
}: {
  testID: string;
  title: string;
  detail: string;
  children?: ReactNode;
}) {
  return (
    <View testID={testID} className="gap-2 rounded-dialog bg-card p-4 shadow-raised">
      <View testID={`${testID}-text`} accessible accessibilityLabel={`${title}. ${detail}`}>
        <Text className="text-subtitle font-semibold text-text">{title}</Text>
        <Text className="mt-2 text-detail text-text-secondary">{detail}</Text>
      </View>
      {children}
    </View>
  );
}

/** A tip: a 44pt inset tile with a line-art glyph, then one short line of text. */
export function Tip({
  testID,
  glyph,
  children,
}: {
  testID: string;
  glyph: TipGlyphKind;
  children: ReactNode;
}) {
  return (
    <View testID={testID} className="flex-row items-center gap-3">
      <View className="size-11 items-center justify-center rounded-card bg-surface shadow-inset">
        <TipGlyph kind={glyph} />
      </View>
      <Text className="flex-1 text-tip text-text-secondary">{children}</Text>
    </View>
  );
}

/** Words a tip stresses, in the main text colour and semibold. */
export function Strong({ children }: { children: string }) {
  return <Text className="font-semibold text-text">{children}</Text>;
}

/**
 * One choice tile of a radio group: a 2pt outline, primary when chosen, a title, and an optional
 * line under it. Screen readers hear a radio with its checked state.
 */
export function ChoiceTile({
  testID,
  title,
  note = null,
  accessibilityLabel = title,
  checked,
  disabled,
  onPress,
}: {
  testID: string;
  title: string;
  note?: string | null;
  accessibilityLabel?: string;
  checked: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={onPress}
      className={`flex-1 gap-1 rounded-card border-2 bg-surface p-3 ${checked ? "border-primary" : "border-border"}`}
    >
      <Text className="text-subtitle font-semibold text-text">{title}</Text>
      {note === null ? null : <Text className="text-detail text-text-secondary">{note}</Text>}
    </Pressable>
  );
}
