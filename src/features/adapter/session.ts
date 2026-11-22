import { AppState } from "react-native";
import { create } from "zustand";
import type { Cancel, Clock, ClockTime } from "@/lib/clock";
import { createBleCentral } from "./bleCentral";
import type { AdapterId, BluetoothAccess, Central, FoundAdapter, Scan } from "./central";
import { type CommandError, createChannel } from "./elm327";
import { type LostProblem, type Reading, readLiveData, setUpAdapter } from "./elmSession";
import type { CanProtocol, Speed } from "./obd";
import {
  type CheckEngineRead,
  readTroubleCodes,
  type SensorScan,
  scanSupportedPids,
} from "./obdDiagnostics";
import {
  decideReconnect,
  type LastFailure,
  matchSavedAdapter,
  reconnectDelayMs,
  shouldScanForSaved,
} from "./reconnectPolicy";
import {
  type AdapterMemory,
  clearSavedAdapter,
  loadSavedAdapter,
  type SavedAdapter,
  storeSavedAdapter,
} from "./savedAdapter";
import type { DongleTransport } from "./transport";

/** Why Bluetooth itself stands in the way: no permission, or the radio is off or missing. */
export type BluetoothProblem =
  | { reason: "bluetooth_permission" }
  | { reason: "bluetooth_unavailable"; bluetooth: "off" | "unsupported" | "not-ready" };

/**
 * Everything the app knows about the adapter connection. `adapter` is the adapter's name.
 * `waiting` is a saved adapter that is not delivering data while the session keeps trying to
 * reach it (legacy phase "waiting"): `problem` says what the last try ran into, null before
 * any, and `scanning` is a scan for it running now. A driver's own connect shows `connecting`
 * while the link comes up; an automatic one stays `waiting` until then, so a parked car does not
 * flash "Connecting" every few seconds.
 */
export type AdapterState =
  | { status: "disconnected" }
  | { status: "unavailable"; adapter: string | null; problem: BluetoothProblem }
  | { status: "waiting"; adapter: string; problem: LostProblem | null; scanning: boolean }
  | { status: "connecting"; adapter: string }
  /** Resetting the ELM327, finding the protocol, and waiting for the first reading. */
  | { status: "initialising"; adapter: string }
  /**
   * Polling. `speedHistory` holds the latest speeds, oldest first, at most `speedHistoryLength`.
   * `since` is when this session's first reading arrived; a new session has a new one.
   */
  | {
      status: "ready";
      adapter: string;
      protocol: CanProtocol;
      reading: Reading;
      speedHistory: readonly Speed[];
      since: ClockTime;
    };

/** An adapter the driver's search heard, as the pairing sheet lists it. */
export type ListedAdapter = FoundAdapter & { label: string; saved: boolean };

/**
 * The driver's search for adapters. `blocked` is Bluetooth refusing the search; `failure` is a
 * scan the platform failed, with its message.
 */
export type Discovery =
  | { status: "idle" }
  | { status: "blocked"; problem: BluetoothProblem }
  | {
      status: "scanning" | "stopped";
      adapters: readonly ListedAdapter[];
      failure: string | null;
    };

/** The adapters a search heard so far, none before one ran or while Bluetooth refuses it. */
export function foundAdapters(discovery: Discovery): readonly ListedAdapter[] {
  return discovery.status === "scanning" || discovery.status === "stopped"
    ? discovery.adapters
    : [];
}

/** What a driver's connect or retry came to. */
export type ConnectOutcome =
  /** Set up, with the protocol the car answered on. */
  | { ok: true; protocol: CanProtocol }
  | { ok: false; problem: LostProblem | BluetoothProblem }
  /** A newer request, or forgetting the adapter, took over before it finished. */
  | { ok: false; problem: null };

/** What screens read about the adapter. */
export type AdapterView = {
  state: AdapterState;
  discovery: Discovery;
  saved: SavedAdapter | null;
  /** Bluetooth access as last read, or null before the radio was first asked. */
  bluetooth: BluetoothAccess | null;
};

/** How many speeds the history keeps: 30 polls, the legacy chart's 30 seconds. */
export const speedHistoryLength = 30;
const pollIntervalMs = 1_000;
/** How long a silent setup command waits to hear the link dropped (legacy LINK_DROP_GRACE_MS). */
const linkDropGraceMs = 2_000;

/** The running session's actions. Only this module calls them, through the exported functions. */
type Controller = {
  search(): Promise<void>;
  connect(adapter: { id: AdapterId; name: string | null }): Promise<ConnectOutcome>;
  retry(): Promise<ConnectOutcome>;
  forget(): void;
  stop(): void;
  readCheckEngine(): Promise<CheckEngineRead>;
  scanSensors(): Promise<SensorScan>;
  readOnce(): Promise<boolean>;
};

/**
 * The one adapter store. `central` is the radio in use: the real one unless the development
 * feature replaced it. `controller` is the running session, null until the root layout starts it,
 * and `memory` where it keeps the saved adapter. `clock` is the central's clock, which the trip
 * recorder follows. Only this module writes it; React reads it through `useAdapter` and
 * `useAdapterState`, other modules through `watchAdapter`.
 */
const useAdapterStore = create<
  AdapterView & {
    central: Central;
    clock: Clock;
    controller: Controller | null;
    memory: AdapterMemory | null;
  }
>(() => {
  const central = createBleCentral();
  return {
    state: { status: "disconnected" },
    discovery: { status: "idle" },
    saved: null,
    bluetooth: null,
    central,
    clock: central.clock,
    controller: null,
    memory: null,
  };
});

/**
 * Reads the adapter state in a component and re-renders when the selected value changes.
 * Select a value that is already in the state (a field, or the state itself), not a new object.
 */
export function useAdapterState<T>(selector: (state: AdapterState) => T) {
  return useAdapterStore((store) => selector(store.state));
}

/** Reads one value of the adapter view in a component, for example `useAdapter((a) => a.saved)`. */
export function useAdapter<T>(selector: (view: AdapterView) => T) {
  return useAdapterStore(selector);
}

/**
 * Calls `listener` with the adapter state and the clock now, then after every change, until the
 * returned function is called. The trip recorder follows the adapter through it.
 */
export function watchAdapter(listener: (state: AdapterState, clock: Clock) => void): Cancel {
  const { state, clock } = useAdapterStore.getState();
  listener(state, clock);
  return useAdapterStore.subscribe((store, previous) => {
    if (store.state !== previous.state) listener(store.state, store.clock);
  });
}

/** The name a found or saved adapter shows: what it advertises, or "WayCAN" and its id's last four (legacy deviceName). */
function adapterLabel(adapter: { id: AdapterId; name: string | null }) {
  return adapter.name ?? `WayCAN ${adapter.id.slice(-4).toUpperCase()}`;
}

/** Bluetooth access as the problem it is, or null when it is on. */
function bluetoothProblem(access: BluetoothAccess): BluetoothProblem | null {
  switch (access.status) {
    case "on":
      return null;
    case "unauthorized":
      return { reason: "bluetooth_permission" };
    case "off":
    case "unsupported":
    case "not-ready":
      return { reason: "bluetooth_unavailable", bluetooth: access.status };
  }
}

/**
 * The session over `central`: loads the saved adapter, reaches for it by the reconnect policy,
 * runs ELM327 setup and the 1 s poll over its link, and answers the driver's search, connect,
 * retry and forget. Every change lands in the store. All its timing runs on `central.clock`.
 * The tolerance rules are the legacy app's (wicanBleService.ts): a failed poll retires the
 * command channel and sets the session up again over the same link, at once the first time and
 * on the backoff after; a dropped link is reached for again at once, then on the backoff.
 * The poll runs only while the app is on screen. Measured on the Android emulator, JS timers stop
 * in the background and fire only inside a background location task, so a timed poll there would
 * come in bursts; instead each background delivery asks for one read (`readOnce`).
 */
function runController(memory: AdapterMemory, central: Central): Controller {
  const { clock } = central;
  let stopped = false;
  let saved = loadSavedAdapter(memory);
  let bluetooth: BluetoothAccess | null = null;
  let appActive = AppState.currentState === "active";
  let backgroundedSinceActive = false;
  /** The link to one adapter. `up` once its connect resolved "connected". */
  let link: {
    transport: DongleTransport;
    adapter: { id: AdapterId; name: string | null };
    up: boolean;
  } | null = null;
  let channel: ReturnType<typeof createChannel> | null = null;
  let sessionLive = false;
  /** The live session's poll: its channel, what it reports, and the speeds so far. */
  let pollState: {
    ch: ReturnType<typeof createChannel>;
    session: { adapter: string; protocol: CanProtocol; since: ClockTime | null };
    history: readonly Speed[];
  } | null = null;
  /** The read under way and which reader runs it, and the timer for the next timed poll. */
  let polling: { reader: "poll" | "delivery"; reading: Promise<boolean> } | null = null;
  let pollTimer: Cancel | null = null;
  /** Failed attempts since the last session became ready; drives the backoff. */
  let failures = 0;
  /** Polls that failed on a session set up again before any poll succeeded. */
  let sessionFailures = 0;
  let lastFailure: LastFailure | null = null;
  let problem: LostProblem | null = null;
  let attempts = 0;
  /** The attempt running now, which a driver's connect waits out so two never share a link. */
  let inFlight: Promise<unknown> = Promise.resolve();
  let timer: Cancel | null = null;
  /** Bumped by every driver's request and by forget, so an older attempt knows it lost. */
  let generation = 0;
  let scan: { handle: Scan; kind: "driver" | "saved" } | null = null;
  let unwatchAccess: Cancel | null = null;
  const lossWaiters = new Set<() => void>();

  const set = (patch: Partial<AdapterView>) => {
    if (!stopped) useAdapterStore.setState(patch);
  };

  /** The state while no session is in progress. Bluetooth outranks the saved adapter (legacy restingPhase). */
  const resting = (): AdapterState => {
    const blocked = bluetooth === null ? null : bluetoothProblem(bluetooth);
    if (blocked)
      return { status: "unavailable", adapter: saved && adapterLabel(saved), problem: blocked };
    if (!saved) return { status: "disconnected" };
    return {
      status: "waiting",
      adapter: adapterLabel(saved),
      problem,
      scanning: scan?.kind === "saved",
    };
  };
  const publishResting = () => set({ state: resting() });

  const facts = () => ({
    saved: saved !== null,
    sessionLive,
    linkUp: !sessionLive && link !== null && link.up && link.adapter.id === saved?.id,
    attemptInFlight: attempts > 0,
    bluetooth: bluetooth?.status ?? "not-ready",
    appActive,
  });

  const clearTimer = () => {
    timer?.();
    timer = null;
  };

  const stopScan = () => {
    scan?.handle.stop();
    scan = null;
  };

  const stopPolling = () => {
    pollTimer?.();
    pollTimer = null;
    pollState = null;
  };

  /** Ends the session and closes the link, if any. */
  const dropLink = () => {
    stopPolling();
    channel?.close();
    channel = null;
    sessionLive = false;
    const closing = link;
    link = null;
    closing?.transport.disconnect();
  };

  /**
   * Keeps trying to reach the saved adapter (legacy scheduleReconnect). Decided again when the
   * timer fires, since the app may have left the foreground or Bluetooth gone off meanwhile;
   * the events that reverse those ask again.
   */
  const scheduleReconnect = (immediate = false) => {
    if (immediate) {
      clearTimer();
      failures = 0;
    }
    if (timer || decideReconnect(facts()) !== "attempt") return;
    timer = clock.after(immediate ? 0 : reconnectDelayMs(failures), () => {
      timer = null;
      if (decideReconnect(facts()) !== "attempt") return;
      void automaticAttempt().then((connected) => {
        if (!connected) scheduleReconnect();
      });
    });
  };

  /** Something changed in the adapter's favour: try now, from a clean backoff (legacy requestReconnect). */
  const requestReconnect = () => {
    if (sessionLive || !saved) return;
    lastFailure = null;
    scheduleReconnect(true);
  };

  const onAccess = (access: BluetoothAccess) => {
    const wasOn = bluetooth?.status === "on";
    bluetooth = access;
    set({ bluetooth: access });
    if (access.status === "on") {
      if (!wasOn) {
        if (attempts === 0 && !sessionLive) publishResting();
        requestReconnect();
      }
      return;
    }
    clearTimer();
    dropLink();
    publishResting();
  };

  const watchAccess = () => {
    unwatchAccess ??= central.watchAccess(onAccess);
  };

  /** Reads access, or asks for it when `ask`, keeping the store and the watch current. */
  const refreshAccess = async (ask: boolean) => {
    const access = ask ? await central.requestAccess() : await central.readAccess();
    if (stopped) return access;
    bluetooth = access;
    set({ bluetooth: access });
    watchAccess();
    return access;
  };

  /**
   * Whether the link under a silent setup command is gone (legacy linkDropped): waits up to 2 s
   * for the loss, since the OS can report it seconds after the command timed out, then asks.
   */
  const linkDropped = async (current: NonNullable<typeof link>) => {
    if (link !== current) return true;
    await new Promise<void>((resolve) => {
      const wake = () => {
        cancel();
        lossWaiters.delete(wake);
        resolve();
      };
      const cancel = clock.after(linkDropGraceMs, wake);
      lossWaiters.add(wake);
    });
    return link !== current || !(await current.transport.linkUp());
  };

  const onLinkLost = (current: NonNullable<typeof link>) => {
    for (const wake of lossWaiters) wake();
    if (link !== current) return;
    current.up = false;
    dropLink();
    problem = { reason: "adapter_unreachable" };
    publishResting();
    lastFailure = null;
    if (saved?.id === current.adapter.id) scheduleReconnect(true);
  };

  /**
   * Retires a channel whose command got no usable reply and sets the session up again over the
   * same link: at once the first time, on the backoff when a set-up-again session fails before any
   * poll succeeds (legacy retireFailedChannel). A failed poll and a diagnostic read that timed out
   * both end here. A closed channel is the link dropping, which `onLinkLost` handles instead.
   */
  const retireChannel = (ch: ReturnType<typeof createChannel>, error: CommandError) => {
    if (channel !== ch || stopped || error.kind === "closed") return;
    stopPolling();
    ch.close();
    channel = null;
    sessionLive = false;
    problem =
      error.kind === "adapter-error"
        ? { reason: "vehicle_not_responding", error }
        : { reason: "adapter_not_responding", error };
    publishResting();
    sessionFailures += 1;
    if (sessionFailures === 1) scheduleReconnect(true);
    else {
      failures = sessionFailures - 1;
      scheduleReconnect();
    }
  };

  /**
   * The channel of the session delivering data, for a diagnostic read, or null without one. A
   * read asked for while an attempt is under way waits it out first, as the legacy
   * requireCommandChannel waited for a reconnect in flight.
   */
  const liveChannel = async () => {
    if (!sessionLive && attempts > 0) await inFlight.catch(() => undefined);
    return sessionLive && !stopped ? channel : null;
  };

  /** Sets the next poll `delayMs` from now, unless the app is away, no session polls, or one is due. */
  const schedulePoll = (delayMs: number) => {
    if (!appActive || !pollState || polling || pollTimer) return;
    pollTimer = clock.after(delayMs, () => {
      pollTimer = null;
      void poll("poll");
    });
  };

  /**
   * Reads the live data once and publishes it, then, on screen, schedules the next poll for one
   * second after this one started. A failed read retires the channel. The app's visibility
   * decides which reader may read, so the two never both do: the timed `poll` only on screen,
   * `delivery` (a background location delivery's one read) only away. Either one refuses while
   * any read is under way, and a timed poll that ends after the app left publishes nothing.
   * Answers whether it published a reading.
   */
  const poll = async (reader: "poll" | "delivery") => {
    const current = pollState;
    if (!current || polling || appActive !== (reader === "poll")) return false;
    const startedAt = clock.now();
    const reading = (async () => {
      const { ch, session, history } = current;
      const read = await readLiveData(ch, clock);
      if (channel !== ch || stopped) return false;
      if (!read.ok) {
        retireChannel(ch, read.error);
        return false;
      }
      sessionFailures = 0;
      if (reader === "poll" && !appActive) return false;
      const since = session.since ?? read.reading.receivedAt;
      const speedHistory = [...history, read.reading.speed].slice(-speedHistoryLength);
      pollState = { ch, session: { ...session, since }, history: speedHistory };
      set({
        state: {
          status: "ready",
          adapter: session.adapter,
          protocol: session.protocol,
          reading: read.reading,
          speedHistory,
          since,
        },
      });
      return true;
    })();
    polling = { reader, reading };
    const published = await reading;
    polling = null;
    schedulePoll(reader === "poll" && published ? pollIntervalMs - (clock.now() - startedAt) : 0);
    return published;
  };

  type AttemptResult =
    | { ok: true; protocol: CanProtocol }
    | { ok: false; failure: LastFailure; problem: LostProblem }
    | "superseded";

  /**
   * Brings up the link to `target`, unless it is already up, then sets the ELM327 up over it and
   * starts polling. The adapter is saved, with its protocol, only once setup succeeded, as the
   * legacy app does. A driver's attempt shows `connecting`; an automatic one stays `waiting`
   * until the link is up. Returns "superseded" when a newer request took over meanwhile.
   */
  const connectAndSetUp = async (
    target: { id: AdapterId; name: string | null },
    mode: "driver" | "automatic",
    gen: number,
  ): Promise<AttemptResult> => {
    const label = adapterLabel(target);
    const superseded = () => gen !== generation || stopped;
    if (link && link.adapter.id !== target.id) dropLink();
    if (mode === "driver") set({ state: { status: "connecting", adapter: label } });
    if (!link?.up) {
      dropLink();
      const transport = central.transport({ id: target.id, name: label });
      const current: NonNullable<typeof link> = { transport, adapter: target, up: false };
      link = current;
      const result = await transport.connect({
        onData: (bytes) => {
          if (link === current) channel?.receive(bytes);
        },
        onLost: () => onLinkLost(current),
      });
      if (superseded()) {
        transport.disconnect();
        if (link === current) link = null;
        return "superseded";
      }
      if (result !== "connected") {
        if (link === current) link = null;
        transport.disconnect();
        problem = { reason: "adapter_unreachable" };
        publishResting();
        return {
          ok: false,
          failure: result === "unknown-id" ? "unknown-id" : "other",
          problem,
        };
      }
      current.up = true;
    }
    const current = link;
    if (!current) return "superseded";
    const ch = createChannel((bytes) => current.transport.write(bytes), clock);
    channel?.close();
    channel = ch;
    set({ state: { status: "initialising", adapter: label } });
    const fromSaved = saved !== null && (saved.id === target.id || mode === "automatic");
    const result = await setUpAdapter(ch, fromSaved ? (saved?.protocol ?? null) : null, () =>
      linkDropped(current),
    );
    if (superseded()) return "superseded";
    if (!result.ok) {
      ch.close();
      if (channel === ch) channel = null;
      // A link that dropped, or one to an adapter that is not the saved one, is not kept.
      if (
        link === current &&
        (result.problem.reason === "adapter_unreachable" || saved?.id !== target.id)
      )
        dropLink();
      problem = result.problem;
      publishResting();
      return { ok: false, failure: "other", problem };
    }
    // A connect by id carries no advertisement, so the name from the last scan stands for the
    // same adapter; another adapter that advertises none must not keep the old one's.
    const next: SavedAdapter = {
      id: target.id,
      name: target.name ?? (saved?.id === target.id ? saved.name : null),
      protocol: result.protocol,
    };
    saved = next;
    storeSavedAdapter(memory, next);
    set({ saved: next });
    failures = 0;
    lastFailure = null;
    problem = null;
    clearTimer();
    sessionLive = true;
    pollState = {
      ch,
      session: { adapter: label, protocol: result.protocol, since: null },
      history: [],
    };
    void poll("poll");
    return { ok: true, protocol: result.protocol };
  };

  /** Counts an attempt as in flight for its whole run. */
  const track = <T>(run: () => Promise<T>) => {
    attempts += 1;
    const running = run().finally(() => {
      attempts -= 1;
    });
    inFlight = running;
    return running;
  };

  /**
   * Scans for the saved adapter (legacy scanForSavedAdapter): ends early once its id is heard,
   * and otherwise matches by id or advertised name when the scan is over. Null when not in range.
   */
  const scanForSaved = async (target: SavedAdapter) => {
    const heard = new Map<AdapterId, FoundAdapter>();
    let handle: Scan | null = null;
    handle = central.scan((adapter) => {
      heard.set(adapter.id, adapter);
      if (adapter.id === target.id) handle?.stop();
    });
    scan = { handle, kind: "saved" };
    publishResting();
    const end = await handle.ended;
    if (scan?.handle === handle) scan = null;
    if (!sessionLive) publishResting();
    return end.status === "failed" ? null : matchSavedAdapter([...heard.values()], target);
  };

  /** One automatic attempt for the saved adapter: by id, or by a scan when the policy says so. */
  const automaticAttempt = () =>
    track(async () => {
      const target = saved;
      if (!target || scan?.kind === "driver") return false;
      const gen = generation;
      let to: { id: AdapterId; name: string | null } = target;
      if (shouldScanForSaved({ lastFailure, failures, linkUp: facts().linkUp })) {
        const found = await scanForSaved(target);
        if (gen !== generation || stopped) return false;
        if (!found) {
          failures += 1;
          lastFailure = "other";
          problem = { reason: "adapter_not_found" };
          publishResting();
          return false;
        }
        to = { id: found.id, name: found.name ?? target.name };
      }
      if (
        saved?.id !== target.id ||
        decideReconnect({ ...facts(), attemptInFlight: false }) !== "attempt"
      )
        return false;
      const result = await connectAndSetUp(to, "automatic", gen);
      if (result === "superseded") return false;
      if (result.ok) return true;
      failures += 1;
      lastFailure = result.failure;
      return false;
    });

  /** A connect the driver asked for. It waits out any attempt in flight, which it supersedes. */
  const driverConnect = async (target: {
    id: AdapterId;
    name: string | null;
  }): Promise<ConnectOutcome> => {
    generation += 1;
    const gen = generation;
    clearTimer();
    if (scan?.kind === "driver") stopScan();
    await inFlight.catch(() => undefined);
    if (gen !== generation || stopped) return { ok: false, problem: null };
    if (sessionLive && link?.adapter.id === target.id && saved?.protocol)
      return { ok: true, protocol: saved.protocol };
    const outcome = await track(async (): Promise<ConnectOutcome> => {
      const access = await refreshAccess(true);
      if (gen !== generation || stopped) return { ok: false, problem: null };
      const blocked = bluetoothProblem(access);
      if (blocked) {
        publishResting();
        return { ok: false, problem: blocked };
      }
      const result = await connectAndSetUp(target, "driver", gen);
      if (result === "superseded") return { ok: false, problem: null };
      return result.ok ? result : { ok: false, problem: result.problem };
    });
    // A failed tap does not end the watch for the saved adapter.
    if (!outcome.ok && outcome.problem !== null) scheduleReconnect();
    return outcome;
  };

  /** Lists `heard`, the saved adapter first, then by signal (legacy currentDevices). */
  const listed = (heard: ReadonlyMap<AdapterId, FoundAdapter>): ListedAdapter[] =>
    [...heard.values()]
      .map((adapter) => ({
        ...adapter,
        label: adapterLabel(adapter),
        saved: adapter.id === saved?.id,
      }))
      .sort((left, right) =>
        left.saved === right.saved
          ? (right.rssi ?? -Infinity) - (left.rssi ?? -Infinity)
          : left.saved
            ? -1
            : 1,
      );

  const appSubscription = AppState.addEventListener("change", (next) => {
    appActive = next === "active";
    if (next === "active") {
      const returning = backgroundedSinceActive;
      backgroundedSinceActive = false;
      schedulePoll(0);
      if (returning) requestReconnect();
      else scheduleReconnect();
    } else if (next === "background") {
      backgroundedSinceActive = true;
      clearTimer();
      pollTimer?.();
      pollTimer = null;
    }
  });

  set({ saved, state: resting(), discovery: { status: "idle" }, bluetooth: null });
  // The radio is only touched with an adapter saved: starting it can prompt on iOS, and pairing owns that.
  if (saved)
    void refreshAccess(false).then(() => {
      if (stopped) return;
      publishResting();
      scheduleReconnect(true);
    });

  /** The driver's search, for the pairing sheet. It holds the reconnect off while it runs. */
  const search = async () => {
    const access = await refreshAccess(true);
    if (stopped) return;
    const blocked = bluetoothProblem(access);
    if (blocked) {
      set({ discovery: { status: "blocked", problem: blocked } });
      if (attempts === 0 && !sessionLive) publishResting();
      return;
    }
    stopScan();
    const heard = new Map<AdapterId, FoundAdapter>();
    set({ discovery: { status: "scanning", adapters: [], failure: null } });
    const handle = central.scan((adapter) => {
      // An advertisement without a name keeps the name an earlier one carried.
      heard.set(adapter.id, {
        ...adapter,
        name: adapter.name ?? heard.get(adapter.id)?.name ?? null,
      });
      if (scan?.handle === handle)
        set({ discovery: { status: "scanning", adapters: listed(heard), failure: null } });
    });
    scan = { handle, kind: "driver" };
    const end = await handle.ended;
    if (scan?.handle !== handle) return;
    scan = null;
    set({
      discovery: {
        status: "stopped",
        adapters: listed(heard),
        failure: end.status === "failed" ? end.message : null,
      },
    });
    scheduleReconnect();
  };

  return {
    search,
    connect: driverConnect,
    async retry(): Promise<ConnectOutcome> {
      if (saved) return driverConnect(saved);
      await search();
      return { ok: false, problem: null };
    },
    forget() {
      generation += 1;
      clearTimer();
      stopScan();
      const id = saved?.id ?? link?.adapter.id ?? null;
      dropLink();
      failures = 0;
      sessionFailures = 0;
      lastFailure = null;
      problem = null;
      saved = null;
      clearSavedAdapter(memory);
      set({ saved: null, state: { status: "disconnected" }, discovery: { status: "idle" } });
      if (id !== null)
        void central
          .forget(id)
          .catch((error: unknown) => console.warn("Could not remove the pairing:", error));
    },
    /**
     * Reads the lamp and the trouble codes over the live session's channel, between polls. A
     * command that timed out retires the channel as a failed poll does.
     */
    async readCheckEngine(): Promise<CheckEngineRead> {
      const ch = await liveChannel();
      if (!ch) return { ok: false, failure: { reason: "not-connected" } };
      const read = await readTroubleCodes(ch, clock);
      if (read.ok) return { ok: true, report: read.value };
      if (read.error.kind === "timeout") retireChannel(ch, read.error);
      return { ok: false, failure: { reason: "adapter-stopped", error: read.error } };
    },
    /** Reads the supported-PID masks over the live session's channel, between polls. */
    async scanSensors(): Promise<SensorScan> {
      const ch = await liveChannel();
      if (!ch) return { ok: false, failure: { reason: "not-connected" } };
      const scan = await scanSupportedPids(ch);
      if (scan.ok) return { ok: true, sensors: scan.value };
      if (scan.error.kind === "timeout") retireChannel(ch, scan.error);
      return { ok: false, failure: { reason: "failed", error: scan.error } };
    },
    /**
     * One read for a background location delivery, while the app is away. A timed poll that was
     * reading when the app left is waited out (it publishes nothing); another delivery's read is
     * not, so two deliveries never both read. False on screen, where the poll runs, and without a
     * live session.
     */
    async readOnce() {
      if (polling?.reader === "delivery") return false;
      await polling?.reading;
      if (!sessionLive || stopped) return false;
      return poll("delivery");
    },
    stop() {
      generation += 1;
      clearTimer();
      stopScan();
      dropLink();
      appSubscription.remove();
      unwatchAccess?.();
      stopped = true;
    },
  };
}

/**
 * Starts the adapter session on the current central with `memory` holding the saved adapter,
 * replacing any running one, until the returned function stops it. With an adapter saved it
 * connects by itself. Call it once at app start; nothing happens on import.
 */
export function startAdapter(memory: AdapterMemory): Cancel {
  const { controller: running, central } = useAdapterStore.getState();
  running?.stop();
  const controller = runController(memory, central);
  useAdapterStore.setState({ controller, memory, clock: central.clock });
  return () => {
    if (useAdapterStore.getState().controller !== controller) return;
    controller.stop();
    useAdapterStore.setState({ controller: null, state: { status: "disconnected" } });
  };
}

/**
 * Replaces the radio, such as with the development feature's stand-in, until the next
 * replacement. A running session starts again on it, with the same saved adapter.
 */
export function replaceCentral(central: Central) {
  const { controller, memory } = useAdapterStore.getState();
  controller?.stop();
  useAdapterStore.setState({
    central,
    clock: central.clock,
    controller: memory ? runController(memory, central) : null,
  });
}

/**
 * Searches 8 s for adapters, for the pairing sheet, asking for Bluetooth permission first where
 * the platform can still ask. The result lands in the store's `discovery`.
 */
export function searchForAdapters() {
  return useAdapterStore.getState().controller?.search() ?? Promise.resolve();
}

/** Connects the adapter the driver chose, and saves it once it is set up. */
export function connectAdapter(adapter: { id: AdapterId; name: string | null }) {
  return (
    useAdapterStore.getState().controller?.connect(adapter) ??
    Promise.resolve<ConnectOutcome>({ ok: false, problem: null })
  );
}

/** Live's "Retry now": connects the saved adapter now, or searches when none is saved. */
export function retryAdapter() {
  return (
    useAdapterStore.getState().controller?.retry() ??
    Promise.resolve<ConnectOutcome>({ ok: false, problem: null })
  );
}

/**
 * Reads the check-engine lamp and the stored, pending and permanent trouble codes once, through
 * the session's one command channel. Not connected when no session is delivering data. The
 * diagnostics feature decides when to call it.
 */
export function readCheckEngine() {
  return (
    useAdapterStore.getState().controller?.readCheckEngine() ??
    Promise.resolve<CheckEngineRead>({ ok: false, failure: { reason: "not-connected" } })
  );
}

/**
 * Scans which standard sensors the car reports, through the session's one command channel, for
 * car setup. Not connected when no session is delivering data.
 */
export function scanSensorSupport() {
  return (
    useAdapterStore.getState().controller?.scanSensors() ??
    Promise.resolve<SensorScan>({ ok: false, failure: { reason: "not-connected" } })
  );
}

/**
 * Reads the car once through the live session and publishes the reading, for one background
 * location delivery while the app is away. Resolves whether a reading was published; false on
 * screen, where the session polls by itself, and without a live session. The trip recorder is
 * the only caller.
 */
export function readAdapterOnce() {
  return useAdapterStore.getState().controller?.readOnce() ?? Promise.resolve(false);
}

/** Disconnects and forgets the saved adapter, including the Android pairing. Nothing reconnects after. */
export function forgetAdapter() {
  useAdapterStore.getState().controller?.forget();
}
