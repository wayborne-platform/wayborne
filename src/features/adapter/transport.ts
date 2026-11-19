import type { Clock } from "@/lib/clock";

/** What a transport reports while connected. The session passes these to `connect`. */
export type TransportEvents = {
  /** Bytes from the adapter, in the order they arrived. One call per BLE notification. */
  onData: (bytes: Uint8Array) => void;
  /** The link went down without `disconnect` being called. Called at most once per connect. */
  onLost: () => void;
};

/**
 * The byte-level link to an OBD dongle. The adapter session is the only caller: it connects once,
 * writes ELM327 commands, reads replies through `onData`, and disconnects when it stops.
 * The real implementation wraps a BLE library; the development feature has a replayed drive.
 */
export type DongleTransport = {
  /** The adapter's advertised name, shown to the driver. */
  readonly name: string;
  /**
   * The clock the adapter's world runs on. A real adapter uses the system clock; a replay runs
   * faster. The session, and through it the trip recorder, take all their time from it.
   */
  readonly clock: Clock;
  /** Opens the link. Events start after it resolves "connected". */
  connect(events: TransportEvents): Promise<"connected" | "unreachable">;
  /** Sends bytes. A failed write surfaces as no reply or as `onLost`. */
  write(bytes: Uint8Array): void;
  /** Closes the link. No events follow, including `onLost`. Safe to call more than once. */
  disconnect(): void;
};
