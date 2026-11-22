import { create } from "zustand";
import { nativeActivityHost } from "./nativeHost";

/*
 * The seam between the Live Activity owner and the platform. iOS carries the steps out through
 * expo-widgets (nativeHost.ts); Android has no Live Activity and gets a host that does nothing
 * (nativeHost.android.ts). The development feature puts a stand-in here that records every call.
 */

/**
 * The colours the activity draws with, read from the tokens in src/ui/tokens.css on the app side:
 * the widget runs in an isolated runtime with no access to the app's styles. Each themed colour has
 * a Lock Screen light and dark value. `band` is the finished score's band fill, or null.
 */
export type ActivityPalette = {
  held: string;
  heldTextLight: string;
  heldTextDark: string;
  badgeLight: string;
  badgeDark: string;
  badgeTextLight: string;
  badgeTextDark: string;
  band: string | null;
};

/**
 * What the activity's layout receives, as JSON, with every word already written and every time in
 * wall-clock epoch milliseconds. `line` is the line under the title and `lineLabel` how VoiceOver
 * reads it; `label` is the finished activity's whole VoiceOver description.
 */
export type TripActivityProps =
  | {
      phase: "recording";
      startedAt: number;
      events: number;
      line: string;
      lineLabel: string;
      palette: ActivityPalette;
    }
  | { phase: "held"; droppedAt: number; heldUntil: number; palette: ActivityPalette }
  | {
      phase: "finished";
      score: number | null;
      duration: string;
      line: string;
      label: string;
      palette: ActivityPalette;
    };

/**
 * The platform's Live Activities of this app. `instances` lists the ids of the ones still showing,
 * including those an earlier run started. `start` returns the new activity's id, or null when the
 * platform refused (activities turned off, or the app not in front); the owner then does not ask
 * again for that trip until the app comes back on screen (see `decideActivity`). `staleDate` is when the system
 * may mark the content out of date; `dismissAt` is when an ended activity leaves the Lock Screen,
 * null to remove it at once. Failures of `update` and `end` are logged, never thrown.
 */
export type ActivityHost = {
  instances(): readonly string[];
  start(props: TripActivityProps, staleDate: Date | null): string | null;
  update(id: string, props: TripActivityProps, staleDate: Date | null): Promise<void>;
  end(id: string, props: TripActivityProps | null, dismissAt: Date | null): Promise<void>;
};

/** The one host store: the host in use. Only this module writes it. */
const useHostStore = create<{ host: ActivityHost }>(() => ({ host: nativeActivityHost }));

/**
 * Replaces the platform host, such as with the development feature's recording stand-in, until
 * the next replacement. The owner uses whichever host is current for each step.
 */
export function replaceActivityHost(host: ActivityHost) {
  useHostStore.setState({ host });
}

/** The host in use now. */
export function activityHost() {
  return useHostStore.getState().host;
}
