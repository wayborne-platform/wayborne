import { create } from "zustand";
import {
  type CheckEngineFailure,
  type CheckEngineReport,
  readCheckEngine,
  watchAdapter,
} from "@/features/adapter";
import type { Cancel, ClockTime } from "@/lib/clock";

/**
 * The check-engine state Home and Live show (legacy troubleCodeService.ts TroubleCodeState):
 * nothing asked yet, a read running, the car's report, or a failed read. A read keeps the last
 * report while it runs and after it fails, so a failed refresh still shows what the car last said.
 * It lives in memory only: codes describe the car now, and a remembered list could show a fault
 * someone already fixed.
 */
export type CheckEngine =
  | { status: "idle" }
  | { status: "reading"; report: CheckEngineReport | null }
  | { status: "read"; report: CheckEngineReport }
  | { status: "failed"; report: CheckEngineReport | null; failure: CheckEngineFailure };

/** The one check-engine store. `running` is the read in flight, which a second request joins. */
const useCheckEngineStore = create<{ state: CheckEngine; running: Promise<void> | null }>(() => ({
  state: { status: "idle" },
  running: null,
}));

/** Reads the check-engine state in a component. Select a value already in it, not a new object. */
export function useCheckEngine<T>(select: (state: CheckEngine) => T) {
  return useCheckEngineStore((store) => select(store.state));
}

/** The last report the car gave, or null before one. */
export function lastReport(state: CheckEngine) {
  return state.status === "idle" ? null : state.report;
}

/**
 * Reads the lamp and the trouble codes through the adapter session now. A request while a read
 * runs joins it (legacy scanTroubleCodes). Opening the codes sheet, "Check again" and "Scan
 * again" call it; so does every new adapter session, through `startCheckEngine`.
 */
export function checkTroubleCodes() {
  const { state, running } = useCheckEngineStore.getState();
  if (running) return running;
  const report = lastReport(state);
  const next = readCheckEngine().then((read) => {
    useCheckEngineStore.setState({
      running: null,
      state: read.ok
        ? { status: "read", report: read.report }
        : { status: "failed", report, failure: read.failure },
    });
  });
  useCheckEngineStore.setState({ running: next, state: { status: "reading", report } });
  return next;
}

/**
 * Checks the codes once each time an adapter session starts delivering data, as the legacy Live
 * screen did once per connection (LiveScreen.tsx, the effect on isApiConnected). Nothing reads
 * them on a timer. The root layout starts it once, until the returned function stops it.
 */
export function startCheckEngine(): Cancel {
  let checkedSession: ClockTime | null = null;
  return watchAdapter((state) => {
    if (state.status !== "ready" || state.since === checkedSession) return;
    checkedSession = state.since;
    void checkTroubleCodes();
  });
}
