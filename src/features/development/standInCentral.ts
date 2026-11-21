import {
  type AdapterId,
  type BluetoothAccess,
  type Central,
  isAdapterId,
  type ScanEnd,
} from "@/features/adapter";
import { type AdapterReplay, adapterPresent, createReplayTransport } from "./replayTransport";

/**
 * What the stand-in radio does: `adapter` has one WayCAN in range that plays the replay,
 * `nothing` finds no adapter, `bluetooth-off` has the radio off, and `permission-refused` has the
 * driver refuse Bluetooth permission.
 */
export type StandInBehaviour = "adapter" | "nothing" | "bluetooth-off" | "permission-refused";

/** The id the stand-in's adapter advertises under. */
const standInId = "replay-waycan";

function standInAdapterId(): AdapterId {
  if (!isAdapterId(standInId)) throw new Error("The stand-in adapter id is empty.");
  return standInId;
}

/** The stand-in's one adapter, as a scan reports it. */
export const standInAdapter = { id: standInAdapterId(), name: "Replay WayCAN" };

/** When a scan hears the adapter, and the signal it reports. */
const heardAfterMs = 1_000;
const signalDbm = -58;
const scanMs = 8_000;

/**
 * A Bluetooth central for development: its radio, scans and one adapter all run on the replay's
 * clock, and its adapter's link is the replay transport, so the session above it runs unchanged.
 * A scan hears the adapter a second in while it is in reach, and lasts 8 s like the real one.
 */
export function createStandInCentral(replay: AdapterReplay, behaviour: StandInBehaviour): Central {
  const { clock } = replay.playhead;
  const transport = createReplayTransport(replay, standInAdapter.name);
  const access = (): BluetoothAccess => {
    switch (behaviour) {
      case "bluetooth-off":
        return { status: "off" };
      case "permission-refused":
        return { status: "unauthorized" };
      case "adapter":
      case "nothing":
        return { status: "on" };
    }
  };
  return {
    clock,
    readAccess: async () => access(),
    requestAccess: async () => access(),
    watchAccess: () => () => {},
    scan(onFound) {
      let finish: (end: ScanEnd) => void = () => {};
      const ended = new Promise<ScanEnd>((resolve) => {
        finish = resolve;
      });
      const cancelHeard = clock.after(heardAfterMs, () => {
        if (behaviour === "adapter" && adapterPresent(replay))
          onFound({ ...standInAdapter, rssi: signalDbm });
      });
      const cancelEnd = clock.after(scanMs, () => finish({ status: "finished" }));
      return {
        ended,
        stop() {
          cancelHeard();
          cancelEnd();
          finish({ status: "stopped" });
        },
      };
    },
    transport: () => transport,
    forget: async () => {},
  };
}
