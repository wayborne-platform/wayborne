import type { Clock, ClockTime } from "@/lib/clock";
import {
  adapterMessages,
  type Command,
  type CommandError,
  type createChannel,
  type Outcome,
} from "./elm327";
import { commandTimeoutMs, supportedPidRange } from "./obd";

/*
 * The diagnostic reads: the check-engine lamp (0101), the stored, pending and permanent trouble
 * codes (03, 07, 0A), and the supported-PID scan (0100, 0120 ... 01C0). Replies are decoded here,
 * once, into typed values. Mode 04 (clear codes) is never sent: it would also reset the emissions
 * monitors and hide a fault a mechanic needs to see (legacy wicanBleService.ts).
 */

type Channel = ReturnType<typeof createChannel>;

declare const troubleCode: unique symbol;
/**
 * A trouble code as SAE J2012 prints it: a system letter and four hex digits, such as P0301.
 * Only the decoder mints one, from the two bytes the car sent.
 */
export type TroubleCode = string & { readonly [troubleCode]: true };

/** Which list a code came from: stored (Mode 03, confirmed), pending (07) or permanent (0A). */
export type TroubleCodeKind = "stored" | "pending" | "permanent";

/** The check-engine lamp as 0101 reports it, or "unknown" when the car did not answer 0101. */
type Lamp = "on" | "off" | "unknown";

/** One code the car listed, with every list it was in, in the order stored, pending, permanent. */
export type FoundCode = {
  code: TroubleCode;
  kinds: readonly [TroubleCodeKind, ...TroubleCodeKind[]];
};

/**
 * What the car said in one read. `codes`: it listed at least one code, sorted by code. `clear`:
 * it answered Mode 03 and listed nothing anywhere. `no-answer`: it did not answer Mode 03 and
 * listed nothing elsewhere, which says nothing about faults, so it is never shown as "no codes".
 * The lamp can be on in every case, such as a fault the car keeps no code for.
 */
export type CheckEngineReport =
  | {
      status: "codes";
      lamp: Lamp;
      codes: readonly [FoundCode, ...FoundCode[]];
      checkedAt: ClockTime;
    }
  | { status: "clear"; lamp: Lamp; checkedAt: ClockTime }
  | { status: "no-answer"; lamp: Lamp; checkedAt: ClockTime };

/**
 * Why a read never reached the car: no session is delivering data, or the adapter stopped
 * answering (or the link dropped) partway through, with the command that failed.
 */
export type CheckEngineFailure =
  | { reason: "not-connected" }
  | { reason: "adapter-stopped"; error: CommandError };

/** One check-engine read: the car's report, or why there is none. */
export type CheckEngineRead =
  | { ok: true; report: CheckEngineReport }
  | { ok: false; failure: CheckEngineFailure };

/**
 * Which standard sensors the car reports. `count` is every PID whose bit was set across the
 * ranges read, the range markers 20, 40 ... included, as the legacy setup wizard counted them;
 * the three booleans are the PIDs the app reads (0D speed, 0C RPM, 11 throttle).
 */
type SensorSupport = { count: number; speed: boolean; rpm: boolean; throttle: boolean };

/** A sensor scan: the support found, or why there is none. */
export type SensorScan =
  | { ok: true; sensors: SensorSupport }
  | { ok: false; failure: { reason: "not-connected" } | { reason: "failed"; error: CommandError } };

const modes = { stored: 0x03, pending: 0x07, permanent: 0x0a } as const;
const kinds = ["stored", "pending", "permanent"] as const satisfies readonly TroubleCodeKind[];

/** The reply's lines as bare hex digits, spaces dropped. */
function compactLines(lines: readonly string[]) {
  return lines.map((line) => line.replaceAll(/[^0-9A-F]/g, ""));
}

/** Whether the adapter printed one of its messages (NO DATA, CAN ERROR ...) or "?" instead of data. */
function adapterDeclined(lines: readonly string[]) {
  return (
    lines.includes("?") ||
    adapterMessages.some((message) => lines.some((line) => line.includes(message)))
  );
}

/** Hex digits as bytes, two at a time; a trailing odd digit is dropped. */
function bytesOf(hex: string) {
  const bytes: number[] = [];
  for (let index = 0; index + 1 < hex.length; index += 2)
    bytes.push(Number.parseInt(hex.slice(index, index + 2), 16));
  return bytes;
}

/**
 * 0101: the monitor status. Every emissions ECU answers with its own `41 01 A B C D` line, and
 * the lamp is on when bit 7 of any A is set (legacy elm327Protocol.ts decodeMonitorStatus). With
 * no readable line the lamp is unknown: the car did not answer, which is not an error. A reply
 * without the 4101 marker and without an adapter message belongs to another command.
 */
const monitorStatus: Command<Lamp> = {
  text: "0101",
  timeoutMs: commandTimeoutMs,
  read: (lines) => {
    const compact = compactLines(lines);
    const statuses = compact.flatMap((line) => {
      const at = line.indexOf("4101");
      const digits = at < 0 ? "" : line.slice(at + 4, at + 12);
      return digits.length === 8 ? [Number.parseInt(digits.slice(0, 2), 16)] : [];
    });
    if (statuses.length > 0)
      return { ok: true, value: statuses.some((status) => (status & 0x80) !== 0) ? "on" : "off" };
    if (adapterDeclined(lines) || compact.some((line) => line.includes("4101")))
      return { ok: true, value: "unknown" };
    return undefined;
  },
};

/**
 * Splits a reply's lines into one byte message per ECU answer. A single frame is one line. A
 * multi-frame answer (three or more codes on CAN) comes in one of two shapes. A standard ELM327
 * prints a byte-count line such as `00A`, then `0:` and `1:` segments. The WayCAN firmware, with
 * headers off, prints neither: its first line is the length's low byte, the response id and five
 * more bytes, and every following line is seven bytes of a consecutive frame, padding included
 * (waycan-firmware elm327.c:879-909). Both are trimmed to the length.
 */
function messagesOf(lines: readonly string[], responseId: number) {
  const messages: number[][] = [];
  let open: { length: number; bytes: number[]; segmented: boolean } | null = null;
  const close = () => {
    if (open) messages.push(open.bytes.slice(0, open.length));
    open = null;
  };
  for (const line of lines) {
    const compact = line.replaceAll(" ", "");
    if (/^[0-9A-F]{3}$/.test(compact)) {
      close();
      open = { length: Number.parseInt(compact, 16), bytes: [], segmented: true };
      continue;
    }
    const segment = /^[0-9A-F]:([0-9A-F]*)$/.exec(compact);
    if (segment && open?.segmented) {
      open.bytes.push(...bytesOf(segment[1] ?? ""));
      continue;
    }
    const bytes = bytesOf(compact.replaceAll(/[^0-9A-F]/g, ""));
    if (open && !open.segmented && open.bytes.length < open.length) {
      open.bytes.push(...bytes);
      continue;
    }
    close();
    const [length = 0, id] = bytes;
    if (bytes.length === 7 && id === responseId && length > 7)
      open = { length, bytes: bytes.slice(1), segmented: false };
    else if (bytes.length > 0) messages.push(bytes);
  }
  close();
  return messages;
}

/** Two code bytes as SAE J2012 text: the top two bits pick P, C, B or U (legacy formatTroubleCode). */
function troubleCodeOf(high: number, low: number): TroubleCode {
  const text = `${"PCBU"[high >> 6]}${(high >> 4) & 0x03}${[high & 0x0f, low >> 4, low & 0x0f]
    .map((nibble) => nibble.toString(16).toUpperCase())
    .join("")}`;
  if (!isTroubleCode(text)) throw new Error(`${text} is not a trouble code.`);
  return text;
}

function isTroubleCode(text: string): text is TroubleCode {
  return /^[PCBU][0-3][0-9A-F]{3}$/.test(text);
}

/**
 * Mode 03, 07 or 0A: the codes of one kind, unique, in the order the car listed them, or
 * "no-answer" when the car did not answer the mode (legacy elm327Protocol.ts decodeTroubleCodes).
 * A CAN answer leads with a code count, so its payload is 1 + 2n bytes; an answer without the
 * count is read in pairs, and 0000 pairs are padding. A negative response (7F and the mode), an
 * adapter message or "?" is no answer. Unlike the legacy decoder, NO DATA is no answer too: on
 * CAN an ECU with nothing stored still answers `43 00`, and the firmware prints NO DATA only when
 * no frame came back at all (elm327.c:1001-1004).
 */
function troubleCodes(kind: TroubleCodeKind): Command<readonly TroubleCode[] | "no-answer"> {
  const mode = modes[kind];
  const text = `0${mode.toString(16).toUpperCase()}`;
  const responseId = mode + 0x40;
  return {
    text,
    timeoutMs: commandTimeoutMs,
    read: (lines) => {
      if (adapterDeclined(lines)) return { ok: true, value: "no-answer" };
      const messages = messagesOf(lines, responseId);
      const answers = messages.filter(([id]) => id === responseId);
      if (answers.length === 0)
        return messages.some(([id, refused]) => id === 0x7f && refused === mode)
          ? { ok: true, value: "no-answer" }
          : undefined;
      const codes: TroubleCode[] = [];
      for (const answer of answers) {
        let payload = answer.slice(1);
        if (payload.length % 2 === 1) payload = payload.slice(1, 1 + (payload[0] ?? 0) * 2);
        for (let index = 0; index + 1 < payload.length; index += 2) {
          const [high = 0, low = 0] = payload.slice(index, index + 2);
          if (high === 0 && low === 0) continue;
          const code = troubleCodeOf(high, low);
          if (!codes.includes(code)) codes.push(code);
        }
      }
      return { ok: true, value: codes };
    },
  };
}

/**
 * Merges the lamp and the three lists into one report: one entry per code with every list it was
 * in, sorted by code (legacy troubleCodes.ts buildTroubleCodeScan, which sorts by severity first;
 * this app has no severities). The car "did not answer" when Mode 03 went unanswered and no list
 * held a code, as the legacy sheet decides.
 */
function reportOf(
  lamp: Lamp,
  lists: readonly (readonly [TroubleCodeKind, readonly TroubleCode[] | "no-answer"])[],
  checkedAt: ClockTime,
): CheckEngineReport {
  const found = new Map<TroubleCode, [TroubleCodeKind, ...TroubleCodeKind[]]>();
  for (const [kind, codes] of lists) {
    if (codes === "no-answer") continue;
    for (const code of codes) {
      const known = found.get(code);
      if (known) known.push(kind);
      else found.set(code, [kind]);
    }
  }
  const [first, ...rest] = [...found]
    .map(([code, foundIn]) => ({ code, kinds: foundIn }))
    .sort((left, right) => left.code.localeCompare(right.code));
  if (first) return { status: "codes", lamp, codes: [first, ...rest], checkedAt };
  const stored = lists.find(([kind]) => kind === "stored")?.[1];
  return { status: stored === "no-answer" ? "no-answer" : "clear", lamp, checkedAt };
}

/**
 * Reads the lamp, then the stored, pending and permanent codes, one command at a time through the
 * session's channel, so the 1 s poll's commands slot in between them (legacy
 * readVehicleTroubleCodes). Fails with the first command that got no reply or whose channel
 * closed; a car that declines a mode is an answer, not a failure.
 */
export async function readTroubleCodes(
  channel: Channel,
  clock: Clock,
): Promise<Outcome<CheckEngineReport>> {
  const lamp = await channel.send(monitorStatus);
  if (!lamp.ok) return lamp;
  const lists: (readonly [TroubleCodeKind, readonly TroubleCode[] | "no-answer"])[] = [];
  for (const kind of kinds) {
    const codes = await channel.send(troubleCodes(kind));
    if (!codes.ok) return codes;
    lists.push([kind, codes.value]);
  }
  return { ok: true, value: reportOf(lamp.value, lists, clock.now()) };
}

/**
 * Reads the supported-PID masks from 0100 on, moving to the next range only while the current
 * one sets the bit for it, up to 01C0 (legacy wicanBleService.ts scanWicanModeOnePids). Any
 * failed range fails the scan, NO DATA included, as it did there.
 */
export async function scanSupportedPids(channel: Channel): Promise<Outcome<SensorSupport>> {
  const supported: number[] = [];
  for (let base = 0x00; base <= 0xc0; base += 0x20) {
    const range = await channel.send(supportedPidRange(base));
    if (!range.ok) return range;
    supported.push(...range.value);
    if (!range.value.includes(base + 0x20)) break;
  }
  return {
    ok: true,
    value: {
      count: supported.length,
      speed: supported.includes(0x0d),
      rpm: supported.includes(0x0c),
      throttle: supported.includes(0x11),
    },
  };
}
