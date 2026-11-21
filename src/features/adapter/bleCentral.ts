import { PermissionsAndroid, Platform, type Permission } from "react-native";
import type { EventSubscription } from "react-native";
import { z } from "zod";
import { type Cancel, systemClock } from "@/lib/clock";
import {
  type AdapterId,
  type BluetoothAccess,
  type Central,
  type FoundAdapter,
  isAdapterId,
  type ScanEnd,
} from "./central";
import type { ConnectResult, DongleTransport, TransportEvents } from "./transport";

/*
 * The real Bluetooth central over react-native-ble-manager. Values and platform rules are the
 * legacy app's (services/wicanBleService.ts), which learned them on phones in cars. Everything the
 * library hands back is parsed here, once.
 */

/** The WayCAN's GATT service and its one characteristic, used for both write and notify. */
const serviceUuid = "FEE0";
const characteristicUuid = "FEE1";
const scanSeconds = 8;
/** A scan whose stop event never arrives is ended this long after it started. */
const scanGuardMs = scanSeconds * 1_000 + 3_000;
const connectTimeoutMs = 15_000;
const linkCheckTimeoutMs = 1_000;
/** How long a request waits for a radio that reports `unknown` (iOS, while its prompt is up) to settle. */
const settleTimeoutMs = 30_000;
/** The stop status both platforms report for a scan that ran its full length. An early stop reports 0. */
const scanTimedOutStatus = 10;

type Manager = (typeof import("react-native-ble-manager"))["default"];

const stateText = z.enum([
  "on",
  "off",
  "unauthorized",
  "unsupported",
  "unknown",
  "resetting",
  "turning_on",
  "turning_off",
]);

/** The library's Bluetooth state as access. Anything it does not name is a radio not ready yet. */
function accessOf(raw: unknown): BluetoothAccess {
  const parsed = stateText.safeParse(raw);
  if (!parsed.success) return { status: "not-ready" };
  switch (parsed.data) {
    case "on":
      return { status: "on" };
    case "off":
    case "turning_off":
      return { status: "off" };
    case "unauthorized":
      return { status: "unauthorized" };
    case "unsupported":
      return { status: "unsupported" };
    case "unknown":
    case "resetting":
    case "turning_on":
      return { status: "not-ready" };
  }
}

const peripheralEvent = z.object({
  id: z.string(),
  rssi: z.number().optional(),
  name: z.string().nullish(),
  advertising: z.object({ localName: z.string().nullish() }).partial().nullish(),
});

/** A discovered peripheral as a found adapter, or null when it has no usable id. */
function foundAdapterOf(raw: unknown): FoundAdapter | null {
  const parsed = peripheralEvent.safeParse(raw);
  if (!parsed.success || !isAdapterId(parsed.data.id)) return null;
  const { id, rssi, name, advertising } = parsed.data;
  return {
    id,
    name: name ?? advertising?.localName ?? null,
    rssi: rssi !== undefined && Number.isFinite(rssi) ? rssi : null,
  };
}

const notificationEvent = z.object({
  peripheral: z.string(),
  service: z.string(),
  characteristic: z.string(),
  value: z.array(z.number().int().min(0).max(255)),
});

const peripheralOnly = z.object({ peripheral: z.string() });
const stopScanEvent = z.object({ status: z.number().optional() });

/** Whether a reported UUID is the short one, in any of the forms the platforms report it. */
function uuidMatches(actual: string, expected: string) {
  return actual.replaceAll("-", "").toUpperCase().includes(expected);
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/** Resolves with the promise's value, or rejects after `ms` of wall time. */
function withTimeout<T>(promise: Promise<T>, ms: number) {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out after ${ms} ms.`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/**
 * iOS answers "Could not find peripheral" when it no longer knows an id, which happens when it
 * reassigned it; Android reports an unknown address as an invalid uuid (legacy isPeripheralUnknownError).
 */
function isUnknownPeripheral(message: string) {
  return /could not find peripheral|invalid peripheral|wrong uuid format/i.test(message);
}

/** The Android runtime permissions a scan and a connect need on this API level (legacy androidPermissions). */
function androidPermissions(): Permission[] {
  const apiLevel = typeof Platform.Version === "number" ? Platform.Version : 0;
  if (apiLevel >= 31)
    return [
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
    ];
  // Before Android 12, finding Bluetooth devices needs fine location.
  if (apiLevel >= 23) return [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
  return [];
}

/**
 * The real central. Creating it touches nothing: the library loads and the manager starts on the
 * first call that needs the radio, which the session makes only with an adapter saved or when
 * the driver searches. No restore identifier: background reconnect is not built yet.
 */
export function createBleCentral(): Central {
  let manager: Promise<Manager> | null = null;
  /** The last scan stop asked for, which a new scan waits out so its stop event is not taken as the new one's. */
  let lastStop: Promise<unknown> = Promise.resolve();

  const loadManager = () => {
    manager ??= import("react-native-ble-manager").then(async ({ default: loaded }) => {
      await loaded.start({ showAlert: false });
      return loaded;
    });
    // A failed start is not kept, so the next call starts again.
    manager.catch(() => {
      manager = null;
    });
    return manager;
  };

  const radioAccess = async (): Promise<BluetoothAccess> => {
    const loaded = await loadManager();
    return accessOf(await loaded.checkState());
  };

  /** Access once the radio has left `unknown`, as it does on iOS when the driver answers the prompt. */
  const settledAccess = async (): Promise<BluetoothAccess> => {
    const access = await radioAccess();
    if (access.status !== "not-ready") return access;
    const loaded = await loadManager();
    return new Promise((resolve) => {
      const done = (next: BluetoothAccess) => {
        clearTimeout(timer);
        subscription.remove();
        resolve(next);
      };
      const subscription = loaded.onDidUpdateState(({ state }) => {
        const next = accessOf(state);
        if (next.status !== "not-ready") done(next);
      });
      const timer = setTimeout(() => done(access), settleTimeoutMs);
    });
  };

  const permitted = async (ask: boolean) => {
    if (Platform.OS !== "android") return true;
    const permissions = androidPermissions();
    if (!ask) {
      const checks = await Promise.all(permissions.map((p) => PermissionsAndroid.check(p)));
      return checks.every(Boolean);
    }
    const result = await PermissionsAndroid.requestMultiple(permissions);
    return permissions.every((p) => result[p] === PermissionsAndroid.RESULTS.GRANTED);
  };

  return {
    clock: systemClock,

    async readAccess() {
      if (!(await permitted(false))) return { status: "unauthorized" };
      return radioAccess();
    },

    async requestAccess() {
      if (!(await permitted(true))) return { status: "unauthorized" };
      return settledAccess();
    },

    watchAccess(listener): Cancel {
      let subscription: EventSubscription | null = null;
      let cancelled = false;
      void loadManager().then(
        (loaded) => {
          if (!cancelled)
            subscription = loaded.onDidUpdateState(({ state }) => listener(accessOf(state)));
        },
        (error: unknown) => console.warn("Could not watch Bluetooth:", messageOf(error)),
      );
      return () => {
        cancelled = true;
        subscription?.remove();
      };
    },

    scan(onFound) {
      let finish: (end: ScanEnd) => void = () => {};
      let stopRequested = false;
      const ended = new Promise<ScanEnd>((resolve) => {
        let open = true;
        finish = (end) => {
          if (!open) return;
          open = false;
          resolve(end);
        };
      });
      const stop = async () => {
        const loaded = await loadManager();
        lastStop = loaded.stopScan().catch(() => undefined);
        await lastStop;
      };
      void (async () => {
        try {
          await lastStop;
          const loaded = await loadManager();
          if (stopRequested) return;
          const discover = loaded.onDiscoverPeripheral((event) => {
            const found = foundAdapterOf(event);
            if (found) onFound(found);
          });
          const stopped = loaded.onStopScan((event) => {
            const status = stopScanEvent.safeParse(event).data?.status ?? 0;
            // Android ends a scan that failed after starting with the native error code instead.
            finish(
              status === scanTimedOutStatus
                ? { status: "finished" }
                : status === 0
                  ? { status: "stopped" }
                  : {
                      status: "failed",
                      message: `The Bluetooth scan stopped with code ${status}.`,
                    },
            );
          });
          const guard = setTimeout(() => {
            finish({ status: "finished" });
            void stop();
          }, scanGuardMs);
          void ended.then(() => {
            clearTimeout(guard);
            discover.remove();
            stopped.remove();
          });
          await loaded.scan({
            serviceUUIDs: [serviceUuid],
            seconds: scanSeconds,
            allowDuplicates: true,
          });
        } catch (error) {
          finish({ status: "failed", message: messageOf(error) });
        }
      })();
      return {
        ended,
        stop() {
          stopRequested = true;
          finish({ status: "stopped" });
          void stop();
        },
      };
    },

    transport(adapter) {
      return bleTransport(adapter.id, adapter.name, loadManager);
    },

    async forget(id) {
      const loaded = await loadManager();
      await loaded.disconnect(id).catch(() => undefined);
      if (Platform.OS === "android") await loaded.removeBond(id);
    },
  };
}

/** The byte link to one WayCAN over its FEE1 characteristic. */
function bleTransport(
  id: AdapterId,
  name: string,
  loadManager: () => Promise<Manager>,
): DongleTransport {
  let subscriptions: EventSubscription[] = [];
  let open = false;

  const release = () => {
    open = false;
    for (const subscription of subscriptions) subscription.remove();
    subscriptions = [];
  };

  return {
    name,
    clock: systemClock,

    async connect(events: TransportEvents): Promise<ConnectResult> {
      release();
      let loaded: Manager;
      try {
        loaded = await loadManager();
      } catch {
        return "unreachable";
      }
      subscriptions = [
        loaded.onDidUpdateValueForCharacteristic((raw) => {
          const event = notificationEvent.safeParse(raw);
          if (
            open &&
            event.success &&
            event.data.peripheral === id &&
            uuidMatches(event.data.service, serviceUuid) &&
            uuidMatches(event.data.characteristic, characteristicUuid)
          )
            events.onData(Uint8Array.from(event.data.value));
        }),
        loaded.onDisconnectPeripheral((raw) => {
          if (!open || peripheralOnly.safeParse(raw).data?.peripheral !== id) return;
          release();
          events.onLost();
        }),
      ];
      try {
        const alreadyUp = await loaded.isPeripheralConnected(id, [serviceUuid]);
        // iOS never times out a connect by itself, so it is bounded here.
        if (!alreadyUp) await withTimeout(loaded.connect(id), connectTimeoutMs);
        await loaded.retrieveServices(id, [serviceUuid]);
        if (Platform.OS === "android") {
          // Android pairs only when asked: bond if not bonded yet, then discover services again,
          // as bonding can change them. iOS pairs through its own system prompt. The WayCAN has no PIN.
          const bonded = await loaded.getBondedPeripherals();
          if (!bonded.some((peripheral) => peripheral.id === id)) {
            await loaded.createBond(id);
            await loaded.retrieveServices(id, [serviceUuid]);
          }
        }
        await loaded.startNotification(id, serviceUuid, characteristicUuid);
        open = true;
        return "connected";
      } catch (error) {
        release();
        // Cancels a connect still pending in the OS, so it cannot land after this attempt gave up.
        await loaded.disconnect(id).catch(() => undefined);
        const message = messageOf(error);
        console.warn(`WayCAN ${id} did not connect:`, message);
        return isUnknownPeripheral(message) ? "unknown-id" : "unreachable";
      }
    },

    write(bytes) {
      if (!open) return;
      void loadManager()
        .then((loaded) => loaded.write(id, serviceUuid, characteristicUuid, [...bytes]))
        .catch((error: unknown) => console.warn("A write to the WayCAN failed:", messageOf(error)));
    },

    async linkUp() {
      try {
        const loaded = await loadManager();
        return await withTimeout(
          loaded.isPeripheralConnected(id, [serviceUuid]),
          linkCheckTimeoutMs,
        );
      } catch {
        return false;
      }
    },

    disconnect() {
      const wasOpen = open || subscriptions.length > 0;
      release();
      if (wasOpen)
        void loadManager()
          .then((loaded) => loaded.disconnect(id))
          .catch(() => undefined);
    },
  };
}
