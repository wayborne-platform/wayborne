import type { DongleTransport, TransportEvents } from "@/features/adapter";
import type { Cancel } from "@/lib/clock";
import type { DriveSample, DriveTimeline } from "../../../fixtures/drives/drive";
import { type Playhead, sampleIndex } from "./playhead";

/**
 * What the virtual adapter replays: the drive, the playhead it plays at (its clock replays faster
 * when it is faster), and the drive seconds it is out of reach, from `from` until `until`
 * (Infinity for good), or null when it never goes.
 */
export type AdapterReplay = {
  drive: DriveTimeline;
  playhead: Playhead;
  away: { from: number; until: number } | null;
};

/** Whether the virtual adapter is in reach at the playhead now. */
export function adapterPresent({ playhead, away }: AdapterReplay) {
  const second = playhead.second();
  return away === null || second < away.from || second >= away.until;
}

/*
 * Timing and bytes follow the WiCAN firmware (waycan-firmware, main/). Paths and lines are noted
 * where each value is used.
 */

/** BLE connection interval 0x20 x 1.25 ms (ble.c:158). Writes and notifications move once per interval. */
const connectionIntervalMs = 40;
/** The ELM327 waits ATST 0x32 x 4.096 ms after the last CAN frame before the prompt (elm327.c:110, :842). */
const canTimeoutMs = 205;
/** How long the ECU takes to answer a request on the bus. */
const ecuReplyMs = 10;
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

/** The mask 0100 answers with: PIDs 0C, 0D and 11 supported. Bit 7 of byte 0 is PID 01. */
const supportedMask = [0x00, 0x18, 0x80, 0x00];

/** The data bytes the ECU answers a Mode 01 PID with, or null when it does not support the PID. */
function modeOneData(pid: number, sample: DriveSample) {
  switch (pid) {
    case 0x00:
      return supportedMask;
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
 * A transport that plays a drive through a virtual WiCAN in ELM327 mode. It answers the commands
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

  /** Formats one CAN single frame from the ECU as the ELM327 prints it (elm327.c:929-967). */
  const frameLine = (data: readonly number[]) => {
    const hex = (byte: number) => byte.toString(16).toUpperCase().padStart(2, "0");
    const separator = display.spaces ? " " : "";
    const header = display.headers ? `7E8${separator}${hex(data.length)}` : "";
    return `${header}${data.map((byte) => `${separator}${hex(byte)}`).join("")}\r`;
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
    const pid = Number.parseInt(command.slice(2, 4), 16);
    const data =
      protocol === vehicleProtocol && sample && command.startsWith("01")
        ? modeOneData(pid, sample)
        : null;
    if (data === null) {
      notify(receivedMs + canTimeoutMs, "NO DATA\r\r>");
      return;
    }
    notify(receivedMs + ecuReplyMs, frameLine([0x41, pid, ...data]));
    notify(receivedMs + ecuReplyMs + canTimeoutMs, "\r>");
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
