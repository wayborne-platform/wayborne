import { useState } from "react";
import { Animated, Image, Linking, Pressable, ScrollView, Text, View } from "react-native";
import { useBackIgnored } from "@/lib/useBackIgnored";
import { useRiseIn } from "@/lib/useRiseIn";
import appIcon from "../../../assets/icon.png";
import { legalLinks } from "./legalLinks";
import { completeOnboarding } from "./store";

/**
 * The consent card's lines (legacy constants/legalLinks.ts SENSITIVE_DATA_CONSENT_ITEMS), each
 * true of this app: Location looks up posted limits rather than estimating speed, Motion detects
 * turning only (braking and acceleration come from the car's speed), Trip logging has no sync,
 * and Family sharing is left out with the accounts it needs.
 */
const consentLines = [
  { label: "Location", text: "used to log trips, look up speed limits, and show route context." },
  { label: "Motion", text: "used to detect turning events." },
  { label: "Trip logging", text: "stores driving events on this device." },
  {
    label: "Background monitoring",
    text: "may continue trip logging when enabled, even after the app is not open.",
  },
] as const;

/** The hint under the checkbox when "Continue" is pressed before accepting (legacy showLegalRequiredHint). */
const acceptHint = "Please accept the Terms and Privacy Policy to continue.";

/**
 * Onboarding, the first screen of a new install (legacy components/Onboarding.tsx, choice view,
 * first version): a bottom sheet over a faint dim with the app icon, the welcome, the driving data
 * consent card, the acceptance checkbox whose Terms and Privacy links open the placeholder pages
 * in the browser, and one button, "Continue". It keeps the legacy sheet's pre-redesign look (a
 * 1pt bordered card, a plain lift shadow). "Continue" stays dimmed until the box is ticked and
 * shows the hint when pressed before; once accepted the sheet slides away and the launch gate
 * opens car setup. Android back does nothing here, as in the legacy app. Rendered by
 * `app/onboarding.tsx`; parts have testIDs under `onboarding`.
 */
export function OnboardingScreen() {
  useBackIgnored();
  const { dim, offset, leave } = useRiseIn();
  const [accepted, setAccepted] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);

  const toggle = () => {
    if (!accepted) setHint(null);
    setAccepted(!accepted);
  };

  const continueOn = () => {
    if (leaving) return;
    if (!accepted) {
      setHint(acceptHint);
      return;
    }
    setLeaving(true);
    leave(() => {
      try {
        completeOnboarding();
      } catch (error) {
        setLeaving(false);
        setHint(
          `Could not save your choice: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    });
  };

  return (
    <View testID="onboarding" className="flex-1 bg-background">
      <Animated.View style={{ opacity: dim }} className="absolute inset-0 bg-welcome-scrim" />
      <Animated.View
        style={{ transform: [{ translateY: offset }] }}
        className="absolute inset-x-0 bottom-0 max-h-sheet-max rounded-t-welcome bg-card shadow-welcome"
      >
        <ScrollView bounces={false} contentContainerClassName="items-center p-5 pb-13">
          <Image
            source={appIcon}
            accessibilityIgnoresInvertColors
            className="size-16 rounded-panel"
            resizeMode="cover"
          />
          <Text
            testID="onboarding-title"
            accessibilityRole="header"
            className="my-2.5 text-center text-value-lg text-text"
          >
            Welcome to Wayborne
          </Text>
          <Text className="mb-3 text-center text-lead text-text">
            Track driving habits in real time, review trips, and build a safer score history over
            time.
          </Text>
          <View
            testID="onboarding-consent"
            className="mb-2.5 w-full max-w-90 rounded-card border border-border bg-background p-3"
          >
            <Text accessibilityRole="header" className="mb-2 text-subtitle font-bold text-text">
              Driving data consent
            </Text>
            {consentLines.map((line) => (
              <Text
                key={line.label}
                testID={`onboarding-consent-${line.label.toLowerCase().replaceAll(" ", "-")}`}
                className="mt-0.75 text-note text-text-secondary"
              >
                <Text className="font-semibold text-text">{line.label}: </Text>
                {line.text}
              </Text>
            ))}
          </View>
          <View className="mb-2.5 w-full max-w-85 flex-row items-start gap-2.5">
            <Pressable
              testID="onboarding-accept"
              accessibilityRole="checkbox"
              accessibilityLabel="I agree to Wayborne's Terms of Service and Privacy Policy"
              accessibilityState={{ checked: accepted }}
              hitSlop={11}
              onPress={toggle}
              className={`mt-px size-5.5 items-center justify-center rounded-bar border-2 ${accepted ? "border-primary bg-primary" : "border-border"}`}
            >
              {accepted ? <View className="size-2 rounded-full bg-primary-on" /> : null}
            </Pressable>
            <View className="flex-1 flex-row flex-wrap">
              <Text className="text-note text-text-secondary">I agree to Wayborne's </Text>
              <LegalLink testID="onboarding-terms" link={legalLinks.terms} />
              <Text className="text-note text-text-secondary"> and </Text>
              <LegalLink testID="onboarding-privacy" link={legalLinks.privacy} />
              <Text className="text-note text-text-secondary">.</Text>
            </View>
          </View>
          {hint === null ? null : (
            <Text
              testID="onboarding-hint"
              accessibilityRole="alert"
              className="mb-2.5 max-w-80 text-center text-caption text-error-text"
            >
              {hint}
            </Text>
          )}
          <Pressable
            testID="onboarding-continue"
            accessibilityRole="button"
            accessibilityHint={accepted ? undefined : acceptHint}
            onPress={continueOn}
            className={`mt-2 mb-3 min-h-13 w-full max-w-80 items-center justify-center rounded-card bg-primary px-10 py-3.5 ${accepted ? "" : "opacity-55"}`}
          >
            <Text className="text-action text-primary-on">Continue</Text>
          </Pressable>
        </ScrollView>
      </Animated.View>
    </View>
  );
}

/**
 * One of the checkbox row's document links, in the primary colour and bold (legacy
 * LegalInlineLinks), opening its page in the browser. Its accessible value is the address, so
 * screen readers hear where the link goes.
 */
function LegalLink({ testID, link }: { testID: string; link: { label: string; url: string } }) {
  return (
    <Text
      testID={testID}
      accessibilityRole="link"
      accessibilityValue={{ text: link.url }}
      onPress={() => void Linking.openURL(link.url)}
      className="text-note font-semibold text-primary"
    >
      {link.label}
    </Text>
  );
}
