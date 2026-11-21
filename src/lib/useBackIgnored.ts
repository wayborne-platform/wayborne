import { useEffect } from "react";
import { BackHandler } from "react-native";

/**
 * Makes Android's hardware back do nothing while the calling screen is mounted, as the legacy
 * onboarding sheet did (a Modal with no onRequestClose). Home and the app switcher still leave.
 */
export function useBackIgnored() {
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => subscription.remove();
  }, []);
}
