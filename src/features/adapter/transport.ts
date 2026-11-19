import type { Clock } from "@/lib/clock";

/** What a transport reports while connected. The session passes these to `connect`. */
export type TransportEvents = {
  /** Bytes from the adapter, in the order they arrived. One call per BLE notification. */
  onData: (bytes: Uint8Array) => void;
  /** The link went down without `disconnect` being called. Called at most once per connect. */
  onLost: () => void;
};

/**
 * How a connect ended. `unknown-id` means the platform does not know the adapter by that id any
 * more (iOS reassigns ids), so only a scan can find it again; `unreachable` is every other failure
 * to bring the link up, from a timeout to a refused bond.
 */
export type ConnectResult = "connected" | "unreachable" | "unknown-id";

/**
 * The byte-level link to an OBD dongle. The adapter session is the only caller: it connects,
 * writes ELM327 commands, reads replies through `onData`, and disconnects when it is done. A
 * transport may connect again after it lost its link or was disconnected.
 * The real implementation wraps a BLE library; the development feature has a replayed drive.
 */
export type DongleTransport = {
  /** The adapter's name, shown to the driver. Trips record it as their adapter. */
  readonly name: string;
  /**
   * The clock the adapter's world runs on. A real adapter uses the system clock; a replay runs
   * faster. The session, and through it the trip recorder, take all their time from it.
   */
  readonly clock: Clock;
  /** Opens the link, within the transport's own connect timeout. Events start after "connected". */
  connect(events: TransportEvents): Promise<ConnectResult>;
  /** Sends bytes. A failed write surfaces as no reply or as `onLost`. */
  write(bytes: Uint8Array): void;
  /**
   * Whether the platform still reports the link up, answered within about a second; a check that
   * fails or does not answer in time is false. The session asks after a setup command went silent.
   */
  linkUp(): Promise<boolean>;
  /** Closes the link. No events follow, including `onLost`. Safe to call more than once. */
  disconnect(): void;
};
