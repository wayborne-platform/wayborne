import { adapterMessages, type Command, type Outcome } from "./elm327";

/** Vehicle speed in the unit the ECU reports. Read it for display through `speedInMph`. */
export type Speed = { readonly kmh: number };

/** Speed in miles per hour, unrounded, as the legacy app shows it. */
export function speedInMph(speed: Speed) {
  return speed.kmh * 0.621371;
}

/** The four CAN protocols the app supports, as ELM327 protocol numbers. Pre-CAN cars are not. */
export const canProtocols = [6, 7, 8, 9] as const;
export type CanProtocol = (typeof canProtocols)[number];

/** Ordinary command timeout. The ELM327 answers within its own 205 ms CAN timeout, so this is generous. */
export const commandTimeoutMs = 5_000;

/** ATZ resets the adapter. It answers with its banner, such as "ELM327 v1.3a". */
export const reset: Command<string> = {
  text: "ATZ",
  timeoutMs: 8_000,
  // Only the banner answers ATZ, so a late reply to a command before the reset is discarded.
  read: (lines) => {
    const banner = lines.find((line) => line.startsWith("ELM327"));
    return banner === undefined ? undefined : { ok: true, value: banner };
  },
};

/** An AT setting that answers OK, such as ATE0 or ATSP6. "?" means the adapter refused it. */
export function setting(text: string): Command<null> {
  return {
    text,
    timeoutMs: commandTimeoutMs,
    read: (lines) => {
      if (lines.includes("OK")) return { ok: true, value: null };
      if (lines.includes("?")) return { ok: false, error: { kind: "refused", command: text } };
      return undefined;
    },
  };
}

/** Two hex digits per byte, upper case, as the PID appears in a command and its reply. */
function hex(byte: number) {
  return byte.toString(16).toUpperCase().padStart(2, "0");
}

/**
 * A Mode 01 request for `pid` whose reply carries `length` data bytes. `decode` reads them through
 * `byte(0)` for A, `byte(1)` for B and so on; the reply has been checked to hold all `length` bytes.
 * The reply line is `41 <pid> <data>`, with or without spaces and headers off. A line for another
 * PID is a late reply and is discarded; an adapter error such as NO DATA fails the command.
 */
function modeOne<T>(
  pid: number,
  length: number,
  decode: (byte: (index: number) => number) => T,
): Command<T> {
  const text = `01${hex(pid)}`;
  const marker = `41${hex(pid)}`;
  return {
    text,
    timeoutMs: commandTimeoutMs,
    read: (lines): Outcome<T> | undefined => {
      const message = adapterMessages.find((candidate) =>
        lines.some((line) => line.includes(candidate)),
      );
      if (message) return { ok: false, error: { kind: "adapter-error", command: text, message } };
      if (lines.includes("?")) return { ok: false, error: { kind: "refused", command: text } };
      const line = lines
        .map((candidate) => candidate.replaceAll(" ", ""))
        .find((candidate) => candidate.startsWith(marker));
      if (line === undefined) return undefined;
      const digits = line.slice(marker.length, marker.length + length * 2);
      if (!/^[0-9A-F]*$/.test(digits) || digits.length !== length * 2)
        return { ok: false, error: { kind: "malformed", command: text, reply: lines.join(" ") } };
      const byte = (index: number) => Number.parseInt(digits.slice(index * 2, index * 2 + 2), 16);
      return { ok: true, value: decode(byte) };
    },
  };
}

/**
 * 01<base> for base 00, 20 ... C0: the supported-PID mask for PIDs base+1 to base+32, decoded to
 * the PIDs whose bit is set. Bit 7 of byte A is base+1, bit 0 of byte D is base+32 (legacy
 * elm327Protocol.ts decodeSupportedModeOnePids).
 */
export function supportedPidRange(base: number): Command<number[]> {
  return modeOne(base, 4, (byte) =>
    Array.from({ length: 32 }, (_, index) => base + index + 1).filter(
      (_, index) => (byte(Math.floor(index / 8)) & (0x80 >> (index % 8))) !== 0,
    ),
  );
}

/** 0100: the first supported-PID mask. Any valid answer proves the car speaks the selected protocol. */
export const supportedPids = supportedPidRange(0x00);

/** 010D: vehicle speed, byte A in km/h. */
export const vehicleSpeed = modeOne(0x0d, 1, (byte): Speed => ({ kmh: byte(0) }));

/** 010C: engine speed, (256A + B) / 4 rpm. */
export const engineRpm = modeOne(0x0c, 2, (byte) => (256 * byte(0) + byte(1)) / 4);

/** 0111: throttle position, A * 100 / 255 percent. */
export const throttlePosition = modeOne(0x11, 1, (byte) => (byte(0) * 100) / 255);
