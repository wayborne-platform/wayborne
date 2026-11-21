import type { Cancel, Clock } from "@/lib/clock";
import type { DongleTransport } from "./transport";

declare const adapterId: unique symbol;
/**
 * The platform's identifier for one adapter: a MAC address on Android, a UUID on iOS. Only a
 * central mints one, from what the radio reported. iOS may hand the same adapter back under a new
 * one, which is why the saved adapter also keeps its advertised name.
 */
export type AdapterId = string & { readonly [adapterId]: true };

/** Narrows a non-empty string the radio or storage reported to an AdapterId. */
export function isAdapterId(text: string): text is AdapterId {
  return text.length > 0;
}

/**
 * One adapter a scan heard. `name` is the name it advertises, or null when it advertised none;
 * `rssi` is its signal in dBm, or null when the platform gave none.
 */
export type FoundAdapter = { id: AdapterId; name: string | null; rssi: number | null };

/**
 * Whether the phone's Bluetooth can be used now. `unauthorized` is a refused or not yet given
 * permission (Android Nearby devices, iOS Bluetooth); `not-ready` is the radio still starting.
 */
export type BluetoothAccess =
  | { status: "on" }
  | { status: "off" }
  | { status: "unauthorized" }
  | { status: "unsupported" }
  | { status: "not-ready" };

/** How a scan ended: it ran its full length, it was stopped, or the platform failed it. */
export type ScanEnd =
  | { status: "finished" }
  | { status: "stopped" }
  | { status: "failed"; message: string };

/** A running scan. `ended` resolves once, however it ends. */
export type Scan = { stop(): void; ended: Promise<ScanEnd> };

/**
 * The Bluetooth central: the one seam between the adapter session and the radio. The real one
 * wraps react-native-ble-manager; the development feature has a stand-in whose adapter is a
 * replayed drive. Only the adapter session calls it. `clock` is the time its world runs on, so the
 * session's reconnect timing runs on it too.
 */
export type Central = {
  readonly clock: Clock;
  /** Reads Bluetooth access without asking the driver for anything. */
  readAccess(): Promise<BluetoothAccess>;
  /** Shows the system's permission request when the platform can still ask, then reads access. */
  requestAccess(): Promise<BluetoothAccess>;
  /** Calls `listener` on every change of access, such as Bluetooth turned off, until cancelled. */
  watchAccess(listener: (access: BluetoothAccess) => void): Cancel;
  /**
   * Scans 8 s for adapters that advertise the WayCAN service, calling `onFound` for every
   * advertisement heard, repeats included (their signal changes). Starting a scan stops any other.
   */
  scan(onFound: (adapter: FoundAdapter) => void): Scan;
  /** The byte link to one adapter. `name` is shown to the driver and names its trips. */
  transport(adapter: { id: AdapterId; name: string }): DongleTransport;
  /** Removes the operating system's pairing with the adapter, where it keeps one (Android). */
  forget(id: AdapterId): Promise<void>;
};
