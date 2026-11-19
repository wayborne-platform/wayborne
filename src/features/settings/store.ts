import { Uniwind } from "uniwind";
import { z } from "zod";
import {
  changeScoringThreshold,
  readDeviceSetting,
  scoringThreshold,
  writeDeviceSetting,
} from "@/features/drive";
import { defaultSpeedingThreshold, type Mph } from "@/features/score";
import { create } from "zustand";

/** How the app looks: always light, always dark, or following the device (legacy ThemePreference). */
export type Appearance = "light" | "dark" | "system";

/** Every device setting, as the app uses them. */
export type Settings = {
  appearance: Appearance;
  /** Mph over the posted limit before a sample counts as speeding. */
  speedingThreshold: Mph;
};

/** The setting row holding the appearance. The threshold's row belongs to the drive feature. */
const appearanceKey = "appearance";

/** A stored appearance, or the legacy default "system" when there is none or it does not parse. */
const storedAppearance = z.enum(["light", "dark", "system"]).catch("system");

/** The one settings store, at the defaults until `loadSettings` fills it. Only the actions below write it. */
const useSettingsStore = create<Settings>(() => ({
  appearance: "system",
  speedingThreshold: defaultSpeedingThreshold,
}));

/**
 * Reads the stored settings into the store and applies the appearance. Synchronous, so the root
 * layout calls it once at module load, before anything renders, and the first frame already has
 * the stored theme.
 */
export function loadSettings() {
  const stored = readDeviceSetting(appearanceKey);
  if (!stored.ok) console.warn("Could not read settings:", stored.message);
  const appearance = storedAppearance.parse(stored.ok ? stored.value : null);
  Uniwind.setTheme(appearance);
  useSettingsStore.setState({ appearance, speedingThreshold: scoringThreshold() });
}

/** Reads one value of the settings in a component, for example `useSettings((s) => s.appearance)`. */
export function useSettings<T>(select: (settings: Settings) => T): T {
  return useSettingsStore(select);
}

/** Applies an appearance to every screen and the status bar at once, and stores it. */
export function setAppearance(appearance: Appearance) {
  Uniwind.setTheme(appearance);
  useSettingsStore.setState({ appearance });
  const stored = writeDeviceSetting(appearanceKey, appearance);
  if (!stored.ok) console.warn("Could not store the appearance:", stored.message);
}

/**
 * Stores a new speeding threshold and rescores every stored trip at it. The store follows only
 * when that succeeded, so it always shows the threshold the scores on screen were computed at.
 */
export function setSpeedingThreshold(threshold: Mph) {
  if (threshold === useSettingsStore.getState().speedingThreshold) return;
  const changed = changeScoringThreshold(threshold);
  if (changed.ok) useSettingsStore.setState({ speedingThreshold: threshold });
  else console.warn("Could not change the speeding threshold:", changed.message);
}
