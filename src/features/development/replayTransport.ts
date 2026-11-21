import type { DongleTransport, TransportEvents } from "@/features/adapter";
import type { Cancel } from "@/lib/clock";
import type { DriveSample, DriveTimeline } from "../../../fixtures/drives/drive";
import { type Playhead, sampleIndex } from "./playhead";

/**
 * What the virtual car's computer holds for the diagnostic modes: byte A of 0101 (bit 7 the
 * lamp, bits 0 to 6 the stored count) and the codes of Modes 03, 07 and 0A as the two bytes the
 * ECU sends, so 0x0301 is P0301 and 0x1234 is P1234. `silent` answers none of those four
 * requests, as a car whose computer ignores them, while the live PIDs keep answering.
 */
type CarCodes =
  | {
      monitorA: number;
      stored: readonly number[];
      pending: readonly number[];
      permanent: readonly number[];
    }
  | "silent";

/**
 * The cars a dev link picks with `codes=`. `none` is the default: no codes, lamp off. `one` has
 * the lamp on for one stored misfire. `several` lists three codes in each of Modes 03 and 07, so
 * both need a multi-frame reply, with P0420 also permanent. `unlisted` has codes without a
 * hand-written note: a maker's code (P1234), a generic code no table holds (P0999), and a pending
 * one only the SAE J2012 data set describes (P0036).
 */
export const carCodes = {
  none: { monitorA: 0x00, stored: [], pending: [], permanent: [] },
  one: { monitorA: 0x81, stored: [0x0301], pending: [], permanent: [] },
  several: {
    monitorA: 0x83,
    stored: [0x0302, 0x0420, 0x0171],
    pending: [0x0442, 0x0455, 0x0301],
    permanent: [0x0420],
  },
  unlisted: { monitorA: 0x82, stored: [0x1234, 0x0999], pending: [0x0036], permanent: [] },
  silent: "silent",
} as const satisfies Record<string, CarCodes>;

/** A name `codes=` accepts. */
export type CarCodesName = keyof typeof carCodes;

/**
 * What the virtual adapter replays: the drive, the playhead it plays at (its clock replays faster
 * when it is faster), the drive seconds it is out of reach, from `from` until `until` (Infinity
 * for good), or null when it never goes, and what the car's computer holds for the diagnostic
 * modes.
 */
export type AdapterReplay = {
  drive: DriveTimeline;
  playhead: Playhead;
  away: { from: number; until: number } | null;
  codes: CarCodesName;
};

/** Whether the virtual adapter is in reach at the playhead now. */
export function adapterPresent({ playhead, away }: AdapterReplay) {
  const second = playhead.second();
  return away === null || second < away.from || second >= away.until;
}

/*
 * Timing and bytes follow the WayCAN firmware (waycan-firmware, main/). Paths and lines are noted
 * where each value is used.
 */

/** BLE connection interval 0x20 x 1.25 ms (ble.c:158). Writes and notifications move once per interval. */
const connectionIntervalMs = 40;
/** The ELM327 waits ATST 0x32 x 4.096 ms after the last CAN frame before the prompt (elm327.c:110, :842). */
const canTimeoutMs = 205;
/** How long the ECU takes to answer a request on the bus. */
const ecuReplyMs = 10;
/** The separation time the firmware's flow control asks between consecutive frames (elm327.c:725). */
const separationMs = 10;
/** What this ECU pads the last consecutive frame with. The firmware prints padding as it comes (elm327.c:901-908). */
const framePadding = 0xaa;
/** Notification payload at the default ATT MTU of 23 (ble.c:229-235). */
const notificationBytes = 20;
/** The simulated connect and service discovery. */
const connectMs = 300;
/** The banner ATZ prints (elm327.c:59, :287). */
const banner = "ELM327 v1.3a";
/** The car's protocol: CAN 11-bit 500 kbaud, the firmware default (elm327.c:107). */
const vehicleProtocol = "6";

/** Display settings the AT commands change. ATZ restores them (elm327.c:119-124). */
function defaultDisplay() {
  return { linefeed: true, spaces: true, headers: false };
}

/** The masks 0100 and 0120 answer with: PIDs 01, 0C, 0D, 11, 20 and 21. Bit 7 of byte 0 is the range's first PID. */
const supportedMasks = { 0x00: [0x80, 0x18, 0x80, 0x01], 0x20: [0x80, 0x00, 0x00, 0x00] } as const;

/**
 * The data bytes the ECU answers a Mode 01 PID with, or null when it does not answer it. 0101 is
 * the monitor status: byte A from the car's codes, then B, C and D for a spark engine with its
 * monitors complete. 0121, distance driven with the lamp on, is always 0 km.
 */
function modeOneData(pid: number, sample: DriveSample, codes: CarCodes) {
  switch (pid) {
    case 0x00:
    case 0x20:
      return supportedMasks[pid];
    case 0x01:
      return codes === "silent" ? null : [codes.monitorA, 0x07, 0xe5, 0x00];
    case 0x21:
      return [0x00, 0x00];
    case 0x0c: {
      const raw = Math.round(sample.rpm * 4);
      return [raw >> 8, raw & 0xff];
    }
    case 0x0d:
      return [sample.speedKmh];
    case 0x11:
      return [Math.round((sample.throttlePercent * 255) / 100)];
    default:
      return null;
  }
}

/**
 * The message the ECU answers Mode 03, 07 or 0A with: the response id, the code count (CAN
 * always sends it), then two bytes per code. Null for another mode, or from a silent car.
 */
function troubleCodeMessage(mode: number, codes: CarCodes) {
  const list =
    mode === 0x03 ? "stored" : mode === 0x07 ? "pending" : mode === 0x0a ? "permanent" : null;
  if (list === null || codes === "silent") return null;
  return [
    mode + 0x40,
    codes[list].length,
    ...codes[list].flatMap((code) => [code >> 8, code & 0xff]),
  ];
}

/**
 * A message as ISO-TP CAN frames, each as its PCI byte and the data bytes after it that the
 * firmware prints: up to 7 bytes fit a single frame; longer ones are a first frame (0x1L, the
 * length's low byte and six bytes) and consecutive frames (0x2N and seven bytes, padded).
 */
function isoTpFrames(message: readonly number[]) {
  if (message.length <= 7) return [{ pci: message.length, bytes: message }];
  const frames = [
    { pci: 0x10 | (message.length >> 8), bytes: [message.length & 0xff, ...message.slice(0, 6)] },
  ];
  for (let start = 6, index = 1; start < message.length; start += 7, index += 1) {
    const chunk = message.slice(start, start + 7);
    frames.push({
      pci: 0x20 | (index & 0x0f),
      bytes: [...chunk, ...Array.from({ length: 7 - chunk.length }, () => framePadding)],
    });
  }
  return frames;
}

/**
 * A transport that plays a drive through a virtual WayCAN in ELM327 mode. It answers the commands
 * the session sends with the bytes the firmware sends, split into 20-byte notifications on 40 ms
 * connection events. Every delay and the drive's time run on the playhead's clock, so a faster
 * clock replays the same drive faster. The drive starts when it first connects, unless pinned.
 * While the adapter is away a connect answers unreachable, and a link up when it goes is lost.
 */
export function createReplayTransport(replay: AdapterReplay, name: string): DongleTransport {
  const { playhead } = replay;
  const { clock } = playhead;
  let events: TransportEvents | null = null;
  let display = defaultDisplay();
  let protocol = vehicleProtocol;
  let pending = "";
  const timers = new Set<Cancel>();

  const later = (delayMs: number, action: () => void) => {
    const cancel = clock.after(delayMs, () => {
      timers.delete(cancel);
      action();
    });
    timers.add(cancel);
  };
  const close = () => {
    events = null;
    for (const cancel of timers) cancel();
    timers.clear();
  };
  /** Sends text after `delayMs`, as notifications of at most 20 bytes. */
  const notify = (delayMs: number, text: string) =>
    later(delayMs, () => {
      for (let start = 0; start < text.length; start += notificationBytes) {
        const chunk = text.slice(start, start + notificationBytes);
        events?.onData(Uint8Array.from(chunk, (character) => character.charCodeAt(0)));
      }
    });

  /** Runs an AT command (without "at") and returns its reply text, as elm327_commands does (elm327.c:1015-1041). */
  const runAt = (command: string) => {
    if (command === "z") {
      display = defaultDisplay();
      return banner;
    }
    const sp = /^sp(a?)(.)/.exec(command);
    if (sp?.[2] !== undefined) {
      // ATSPAh with a non-CAN h becomes protocol 4 (elm327.c:445-460).
      protocol = sp[1] === "a" && !"6789".includes(sp[2]) ? "4" : sp[2];
      return "OK";
    }
    const toggle = /^([elsh])([01])/.exec(command);
    if (toggle) {
      const on = toggle[2] === "1";
      if (toggle[1] === "l") display.linefeed = on;
      if (toggle[1] === "s") display.spaces = on;
      if (toggle[1] === "h") display.headers = on;
      // ATE is stored but this firmware never echoes (elm327.c:183-198).
      return "OK";
    }
    return "?";
  };

  /**
   * Formats one CAN frame from the ECU as the firmware prints it: the header and PCI byte only
   * with headers on, then the data bytes, each after a space when spaces are on (elm327.c:929-967).
   */
  const frameLine = ({ pci, bytes }: { pci: number; bytes: readonly number[] }) => {
    const hex = (byte: number) => byte.toString(16).toUpperCase().padStart(2, "0");
    const separator = display.spaces ? " " : "";
    const header = display.headers ? `7E8${separator}${hex(pci)}` : "";
    return `${header}${bytes.map((byte) => `${separator}${hex(byte)}`).join("")}\r`;
  };

  /** Answers an OBD request such as "010d", as elm327_request does (elm327.c:745-1012). */
  const request = (command: string, receivedMs: number) => {
    if (!"6789".includes(protocol)) {
      notify(receivedMs, "12".includes(protocol) ? "NO DATA\r\r>" : "BUS INIT: ...ERROR\r\r>");
      return;
    }
    if (command.length / 2 > 7) {
      notify(receivedMs, "?\r>");
      return;
    }
    const { samples, intervalMs } = replay.drive;
    const sample = samples[sampleIndex(playhead.second(), intervalMs)];
    const mode = Number.parseInt(command.slice(0, 2), 16);
    const pid = Number.parseInt(command.slice(2, 4), 16);
    const codes = carCodes[replay.codes];
    let message: readonly number[] | null = null;
    if (protocol === vehicleProtocol && sample) {
      if (mode === 0x01) {
        const data = modeOneData(pid, sample, codes);
        message = data === null ? null : [0x41, pid, ...data];
      } else if (command.length === 2) message = troubleCodeMessage(mode, codes);
    }
    if (message === null) {
      notify(receivedMs + canTimeoutMs, "NO DATA\r\r>");
      return;
    }
    // Each frame is its own reply line; the prompt follows the CAN timeout after the last (elm327.c:1007).
    const frames = isoTpFrames(message);
    for (const [index, frame] of frames.entries())
      notify(receivedMs + ecuReplyMs + index * separationMs, frameLine(frame));
    notify(receivedMs + ecuReplyMs + (frames.length - 1) * separationMs + canTimeoutMs, "\r>");
  };

  /** Runs one complete command line, lower case with spaces dropped as elm327_process_cmd does (elm327.c:1062-1168). */
  const run = (command: string) => {
    const receivedMs = connectionIntervalMs;
    if (command.startsWith("at")) {
      const reply = runAt(command.slice(2));
      // The reply and the prompt are two queue items that one notification carries (elm327.c:1097-1110).
      notify(receivedMs, `${reply}${display.linefeed ? "\r\n" : "\r"}\r>`);
    } else if (command !== "") request(command, receivedMs);
  };

  return {
    name,
    clock,
    connect(listeners) {
      close();
      return new Promise((resolve) => {
        later(connectMs, () => {
          playhead.begin();
          if (!adapterPresent(replay)) return resolve("unreachable");
          events = listeners;
          display = defaultDisplay();
          pending = "";
          const { away } = replay;
          if (away !== null && playhead.second() < away.from)
            later((away.from - playhead.second()) * 1000, () => {
              const lost = events;
              close();
              lost?.onLost();
            });
          resolve("connected");
        });
      });
    },
    linkUp: async () => events !== null,
    write(bytes) {
      if (!events) return;
      for (const byte of bytes) {
        const character = String.fromCharCode(byte).toLowerCase();
        if (character !== "\r") {
          if (character !== " " && character !== "\n") pending += character;
          continue;
        }
        const command = pending;
        pending = "";
        run(command);
        // A reset drops the rest of the incoming buffer (elm327.c:1112-1129).
        if (command === "atz") break;
      }
    },
    disconnect: close,
  };
}
