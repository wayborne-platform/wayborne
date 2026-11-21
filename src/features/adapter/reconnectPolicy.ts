import type { AdapterId, BluetoothAccess, FoundAdapter } from "./central";

/*
 * How the session keeps looking for the saved adapter while the app is in the foreground, as pure
 * decisions. The session reads its facts, asks here, and acts. Rules and values are the legacy
 * app's (utils/bleReconnectPolicy.ts), which learned them from field logs: a connect requested
 * before the radio was on failed for good, and iOS handed the same WayCAN back under a new id.
 */

/** First retry delay. Doubles per consecutive failure. */
const baseDelayMs = 2_000;
/** Cap on the delay between attempts before the tail. */
const maxDelayMs = 15_000;
/** After this many consecutive failures the adapter is most likely not in the car. */
const tailAfterFailures = 8;
/** Delay between attempts in the tail. */
const tailDelayMs = 60_000;
/** Every Nth consecutive failure scans for the adapter instead of connecting by id, before the tail. */
const scanEveryFailures = 3;

/**
 * How long to wait before the next attempt after `failures` consecutive failed ones: 2 s
 * doubling to a 15 s cap, then 60 s from the eighth failure on (legacy reconnectDelayMs).
 */
export function reconnectDelayMs(failures: number) {
  return failures >= tailAfterFailures
    ? tailDelayMs
    : Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, failures));
}

/** Try now, not now but a later event will ask again, or there is nothing to reconnect. */
export type ReconnectAction = "attempt" | "wait" | "stop";

/** What the decision reads. Every field is a fact the session holds now. */
export type ReconnectFacts = {
  /** Whether an adapter is saved. Forgetting it clears it, which is the legacy manual disconnect. */
  saved: boolean;
  /** A session is polling now. */
  sessionLive: boolean;
  /** The link to the saved adapter is up though its session is gone, as a failed poll leaves it. */
  linkUp: boolean;
  /** A connection attempt is already running. */
  attemptInFlight: boolean;
  bluetooth: BluetoothAccess["status"];
  /** The app is in the foreground. */
  appActive: boolean;
};

/**
 * Whether to try reaching the saved adapter now (legacy decideReconnectPoll). Nothing to do
 * without a saved adapter or with a live session. Every radio command is refused until Bluetooth
 * is on, and a change of access asks again. Work on a link that is still up happens in any app
 * state; a search only in the foreground, which asks again when it returns.
 */
export function decideReconnect(facts: ReconnectFacts): ReconnectAction {
  if (!facts.saved || facts.sessionLive) return "stop";
  if (facts.bluetooth !== "on" || facts.attemptInFlight) return "wait";
  if (facts.linkUp) return "attempt";
  return facts.appActive ? "attempt" : "wait";
}

/**
 * What the last failed attempt died of, as far as choosing the next one goes: the platform no
 * longer knowing the saved id, or anything else.
 */
export type LastFailure = "unknown-id" | "other";

/**
 * Whether the next attempt scans for the saved adapter rather than connecting by id (legacy
 * shouldScanForSavedAdapter). Never over a link that is up. Always when the platform no longer
 * knows the id. Otherwise on every third consecutive failure before the tail, which tells an
 * unpowered adapter from one under a new id without a scan every time.
 */
export function shouldScanForSaved(input: {
  lastFailure: LastFailure | null;
  failures: number;
  linkUp: boolean;
}) {
  if (input.linkUp) return false;
  if (input.lastFailure === "unknown-id") return true;
  return (
    input.failures > 0 &&
    input.failures < tailAfterFailures &&
    input.failures % scanEveryFailures === 0
  );
}

/**
 * The saved adapter among the adapters a finished scan heard (legacy matchSavedAdapter): by id,
 * or else by the name it advertised when saved, only when exactly one adapter carries that name.
 */
export function matchSavedAdapter(
  found: readonly FoundAdapter[],
  saved: { id: AdapterId; name: string | null },
) {
  const byId = found.find((adapter) => adapter.id === saved.id);
  if (byId) return byId;
  if (saved.name === null) return null;
  const byName = found.filter((adapter) => adapter.name === saved.name);
  return byName.length === 1 ? (byName[0] ?? null) : null;
}
