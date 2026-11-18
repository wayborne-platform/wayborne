import { create } from "zustand";
import { type CommandError, createChannel } from "./elm327";
import {
  type CanProtocol,
  canProtocols,
  engineRpm,
  reset,
  setting,
  type Speed,
  supportedPids,
  throttlePosition,
  vehicleSpeed,
} from "./obd";
import type { DongleTransport } from "./transport";

/** One poll of the three live PIDs, decoded. `receivedAt` is epoch milliseconds. */
export type Reading = {
  speed: Speed;
  rpm: number;
  throttlePercent: number;
  receivedAt: number;
};

/**
 * Why a session ended, by the failure classes the legacy app reports
 * (docs/ANALYTICS.md in the legacy repo). Bluetooth permission and availability belong to the
 * real transport and are not here yet.
 */
export type LostProblem =
  /** The link dropped, or never came up. */
  | { reason: "adapter_unreachable" }
  /** The link is up but the adapter refused setup, went silent, or sent data that cannot be read. */
  | { reason: "adapter_not_responding"; error: CommandError }
  /** The adapter answers but the car does not: no protocol answered, or a poll got NO DATA. */
  | { reason: "vehicle_not_responding"; error: CommandError };

/** Everything the app knows about the adapter. `adapter` is the transport's advertised name. */
export type AdapterState =
  | { status: "disconnected" }
  | { status: "connecting"; adapter: string }
  /** Resetting the ELM327, finding the protocol, and waiting for the first reading. */
  | { status: "initialising"; adapter: string }
  /** Polling. `speedHistory` holds the latest speeds, oldest first, at most `speedHistoryLength`. */
  | {
      status: "ready";
      adapter: string;
      protocol: CanProtocol;
      reading: Reading;
      speedHistory: readonly Speed[];
    }
  | { status: "lost"; adapter: string; problem: LostProblem };

/** How many speeds the history keeps: 30 polls, the legacy chart's 30 seconds. */
export const speedHistoryLength = 30;
const pollIntervalMs = 1_000;

/**
 * The one adapter store. `stop` ends the running session, or is null when none runs.
 * Only this module writes it; React reads it through `useAdapterState`.
 */
const useAdapterStore = create<{ state: AdapterState; stop: (() => void) | null }>(() => ({
  state: { status: "disconnected" },
  stop: null,
}));

/**
 * Reads the adapter state in a component and re-renders when the selected value changes.
 * Select a value that is already in the state (a field, or the state itself), not a new object.
 */
export function useAdapterState<T>(selector: (state: AdapterState) => T) {
  return useAdapterStore((store) => selector(store.state));
}

/** Ends the running session, if any, disconnects its transport, and sets the state to disconnected. */
function stopAdapterSession() {
  useAdapterStore.getState().stop?.();
}

/**
 * Starts the adapter session over `transport`, replacing any running one. The session owns the
 * transport from here: it connects, sets up the ELM327, finds the CAN protocol, then polls speed,
 * RPM and throttle about once a second until the link drops, a command fails, or it is stopped.
 * Every change lands in the store. Nothing outside this function talks to the transport.
 */
export function startAdapterSession(transport: DongleTransport) {
  stopAdapterSession();
  const adapter = transport.name;
  const channel = createChannel((bytes) => transport.write(bytes));
  let running = true;
  let nextPoll: ReturnType<typeof setTimeout> | undefined;

  const end = () => {
    running = false;
    clearTimeout(nextPoll);
    channel.close();
  };
  const publish = (state: AdapterState) => {
    if (running) useAdapterStore.setState({ state });
  };
  /** Ends the session in the lost state. `stop` stays set, so stopping still releases the transport. */
  const lose = (problem: LostProblem) => {
    publish({ status: "lost", adapter, problem });
    end();
  };
  /** Ends the session for a failed command. A timeout or refusal is the adapter; an adapter error such as NO DATA is the car. */
  const fail = (error: CommandError) =>
    lose({
      reason: error.kind === "adapter-error" ? "vehicle_not_responding" : "adapter_not_responding",
      error,
    });

  useAdapterStore.setState({
    state: { status: "connecting", adapter },
    stop: () => {
      end();
      transport.disconnect();
      useAdapterStore.setState({ state: { status: "disconnected" }, stop: null });
    },
  });

  /** Connects, resets and configures the ELM327, then finds the protocol. Null when the session ended. */
  async function setUp() {
    const connected = await transport.connect({
      onData: (bytes) => channel.receive(bytes),
      onLost: () => {
        if (running) lose({ reason: "adapter_unreachable" });
      },
    });
    if (!running) return null;
    if (connected === "unreachable") {
      lose({ reason: "adapter_unreachable" });
      return null;
    }
    publish({ status: "initialising", adapter });
    for (const command of [reset, ...["ATE0", "ATL0", "ATS0", "ATH0"].map(setting)]) {
      const outcome = await channel.send<unknown>(command);
      if (!running) return null;
      // Setup failing is always the adapter, even NO DATA: the car is not involved yet.
      if (!outcome.ok) {
        lose({ reason: "adapter_not_responding", error: outcome.error });
        return null;
      }
    }
    return detectProtocol();
  }

  /**
   * Tries each CAN protocol with ATSP and 0100 and returns the first the car answers, as the
   * legacy app does. A timeout means the adapter went silent: a silent car answers NO DATA.
   */
  async function detectProtocol() {
    let lastError: CommandError | null = null;
    for (const protocol of canProtocols) {
      for (const command of [setting(`ATSP${protocol}`), supportedPids]) {
        const outcome = await channel.send<unknown>(command);
        if (!running) return null;
        if (outcome.ok) {
          if (command === supportedPids) return protocol;
          continue;
        }
        if (outcome.error.kind === "timeout" || outcome.error.kind === "closed") {
          lose({ reason: "adapter_not_responding", error: outcome.error });
          return null;
        }
        lastError = outcome.error;
        break;
      }
    }
    if (lastError) lose({ reason: "vehicle_not_responding", error: lastError });
    return null;
  }

  /** Reads speed, RPM and throttle once. Null when a command failed or the session ended. */
  async function read(): Promise<Reading | null> {
    const speed = await channel.send(vehicleSpeed);
    if (!running) return null;
    if (!speed.ok) {
      fail(speed.error);
      return null;
    }
    const rpm = await channel.send(engineRpm);
    if (!running) return null;
    if (!rpm.ok) {
      fail(rpm.error);
      return null;
    }
    const throttle = await channel.send(throttlePosition);
    if (!running) return null;
    if (!throttle.ok) {
      fail(throttle.error);
      return null;
    }
    return {
      speed: speed.value,
      rpm: rpm.value,
      throttlePercent: throttle.value,
      receivedAt: Date.now(),
    };
  }

  /**
   * Polls one reading, publishes it, and schedules the next poll for one second after this one
   * started. The next poll is only scheduled once this one finishes, so two never overlap.
   */
  async function poll(protocol: CanProtocol, history: readonly Speed[]) {
    const startedAt = Date.now();
    const reading = await read();
    if (!reading) return;
    const speedHistory = [...history, reading.speed].slice(-speedHistoryLength);
    publish({ status: "ready", adapter, protocol, reading, speedHistory });
    nextPoll = setTimeout(
      () => void poll(protocol, speedHistory),
      Math.max(0, pollIntervalMs - (Date.now() - startedAt)),
    );
  }

  void setUp().then((protocol) => {
    if (protocol !== null && running) void poll(protocol, []);
  });
}
