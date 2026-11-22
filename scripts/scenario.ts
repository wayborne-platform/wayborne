// oxlint's type-aware pass ignores tsconfig `types`, so Node's types are referenced here.
/// <reference types="node" />
/**
 * Runs scenarios from scenarios/ against the real app on the Android emulator, one after another.
 *
 *   pnpm scenario <name>... --agent-device <command>   or   AGENT_DEVICE=<command> pnpm scenario <name>...
 *   pnpm scenario --all --agent-device <command>
 *
 * <command> is the agent-device command T3 Code's device_open returns. Every launch, tap, wait,
 * screenshot and recording goes through it. The install check, Metro and the bundle warm-up are
 * done once for all of them. Each scenario writes artifacts/scenarios/<runId>/ (index.html,
 * report.json, metro.log, install.log, video, screenshots) and prints one JSON line on stdout.
 * A scenario that could not run is run once more, and its line and page give the first attempt's
 * reason; one that failed is never run again. A screen recording agent-device can no longer
 * reattach stops the whole run at once, without the retry, and the scenarios after it are listed
 * as not run. When a step finds a known system dialog over the
 * app (only those in `knownDialogs`), the driver accepts it, retries once, and the page and the
 * JSON line say so, unless the scenario sets `knownDialogs: "leave"`. Exits with the worst final outcome: 0 all passed,
 * 1 one failed, 2 one could not run. Progress goes to stderr.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, openSync, readdirSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { renderPage } from "./scenario-page.ts";

/** What a step can do to the app. Every call goes through the agent-device command. */
export type Driver = {
  /** Waits until the element with this testID is on screen. Fails the step after `timeoutMs`. */
  waitFor(id: string, timeoutMs?: number): Promise<void>;
  /**
   * Waits up to 5 s for the element with this testID to be on screen, then taps it. One that
   * never appears fails the step, as an expectation would.
   */
  press(id: string): Promise<void>;
  /**
   * Waits up to 5 s for the element with this testID, then taps the screen 80 px above it, at its
   * horizontal centre, such as the dimmed area over a centred card.
   */
  pressAbove(id: string): Promise<void>;
  /** Fails the step unless the element with this testID is visible right now. */
  expectVisible(id: string): Promise<void>;
  /** Fails the step unless no element with this testID is on screen, such as a second trip row. */
  expectAbsent(id: string): Promise<void>;
  /** Fails the step unless the element with this testID is on screen and enabled, or disabled. */
  expectEnabled(id: string, enabled: boolean): Promise<void>;
  /**
   * One accessibility attribute of the element with this testID as agent-device reports it, or
   * null when it has none, such as `checked`, or `contentDescription`, where Android reports an
   * element's accessible value (`accessibilityValue.text`). Fails the step when it is not on screen.
   */
  attribute(id: string, name: string): Promise<string | number | boolean | null>;
  /**
   * Waits up to `timeoutMs` until another app is in front of this one, such as the browser a link
   * opened, without reading anything of it. Fails the step if this app stays in front.
   */
  waitForOtherApp(timeoutMs?: number): Promise<void>;
  /**
   * Switches the device to light or dark appearance and gives the app a moment to redraw.
   * A run that calls it leaves the device in light appearance when it ends.
   */
  setAppearance(mode: Appearance): Promise<void>;
  /** Opens a deep link in the app, such as a dev scenario link. */
  openLink(url: string): Promise<void>;
  /**
   * Waits until the element's text (its accessibility label) equals `text`, or matches it when it
   * is a pattern. Fails the step after `timeoutMs` with the last text seen.
   */
  waitForText(id: string, text: string | RegExp, timeoutMs?: number): Promise<void>;
  /** Fails the step unless the element's text equals `text`, or matches it, right now. */
  expectText(id: string, text: string | RegExp): Promise<void>;
  /** The element's text (its accessibility label) now. Fails the step when it is not on screen. */
  readText(id: string): Promise<string>;
  /**
   * Kills the app and opens it again through the launch link, as a driver whose phone closed the
   * app would, then waits for the element with this testID. App data stays.
   */
  relaunch(waitForId: string): Promise<void>;
  /** Lets `ms` pass with the app untouched, for behaviour that needs time to pass, such as a drive. */
  idle(ms: number): Promise<void>;
  /** Sends the device to its home screen, so the app goes to the background but keeps running. */
  goHome(): Promise<void>;
  /** Brings the running app back to the foreground, as tapping its icon would. */
  returnToApp(): Promise<void>;
  /** Presses the system back button, as Android's hardware back. */
  back(): Promise<void>;
  /** Scrolls down until the element with this testID is on screen. Fails the step if it never shows. */
  scrollTo(id: string): Promise<void>;
  /**
   * Waits up to `timeoutMs` for a system dialog, such as a permission request, then taps the
   * button with this exact label, such as "While using the app" or "Don't allow".
   */
  answerDialog(button: string, timeoutMs?: number): Promise<void>;
  /**
   * Waits up to `timeoutMs` for a system dialog, such as a dev link's result, and fails the step
   * unless one of its texts (title, message or a button) equals `text`. The dialog stays open.
   */
  expectDialog(text: string, timeoutMs?: number): Promise<void>;
  /**
   * Grants, denies or resets one of the app's permissions in the system; `all` is every runtime
   * permission the app declares, background location included. On Android denying or resetting a
   * granted permission kills the app; relaunch it afterwards.
   */
  setPermission(
    action: "grant" | "deny" | "reset",
    permission: "location" | "notifications" | "all",
  ): Promise<void>;
  /**
   * Waits up to `timeoutMs` for an element with this exact text anywhere on screen, such as a
   * notification in the shade, which has no testID.
   */
  waitForLabel(text: string, timeoutMs?: number): Promise<void>;
  /** `waitForLabel`, then taps it, such as an option on a system Settings page. */
  pressText(text: string, timeoutMs?: number): Promise<void>;
  /** Pulls the notification shade down from the top of the screen. `back` closes it. */
  openNotifications(): Promise<void>;
  /**
   * Moves the emulator's GPS fix, through the emulator console (`adb emu geo fix`): agent-device
   * reports success for its own location command, but Android's fix does not move.
   */
  setLocation(latitude: number, longitude: number): Promise<void>;
  /** Clears the device log, so `logCount` counts from now. */
  clearLog(): Promise<void>;
  /** How many lines of the device log since `clearLog` contain `text`. */
  logCount(text: string): Promise<number>;
  /**
   * The app's foreground services as Android lists them (`dumpsys activity services`): one entry
   * per service running in the foreground, with its notification channel.
   */
  foregroundServices(): Promise<{ service: string; channel: string }[]>;
  /** The title and text of each notification the app shows now (`dumpsys notification`). */
  notifications(): Promise<{ title: string; text: string }[]>;
  /**
   * Copies the app's trip database (with its WAL) into the run folder and returns the path of the
   * copy, for a step to count rows in with node:sqlite.
   */
  pullDatabase(name: string): Promise<string>;
  /**
   * The names of the files in a folder of the app's private data, such as `cache`, sorted.
   * `external-cache` is the app's cache on shared storage, empty when it does not exist.
   */
  listAppFiles(folder: string): Promise<string[]>;
  /**
   * Copies a file of the app's private data, such as `cache/x.json`, or of its external cache,
   * such as `external-cache/x.png`, into the run folder as `name` and returns the copy's path.
   */
  pullAppFile(appPath: string, name: string): Promise<string>;
  /**
   * Saves `text` in the run folder as `name`, then puts it in the app's documents folder
   * (`files/<name>`, where the dev exchange link picks from) or the device's shared Download
   * folder, where the system document picker finds it.
   */
  pushText(name: string, text: string, to: "app-documents" | "downloads"): Promise<void>;
  /**
   * Clears the app's data as a fresh install would, opens it again, meets first run as the
   * scenario does (see `Scenario.firstRun`), and waits for this testID.
   */
  clearAppData(waitForId: string): Promise<void>;
  /**
   * In the system document picker, waits up to `timeoutMs` for the file with this exact name and
   * picks it. The tap is held 80 ms: the picker ignores agent-device's plain tap on a file.
   */
  pickFile(name: string, timeoutMs?: number): Promise<void>;
  /**
   * Turns Google's "Location Accuracy" on or off on its page in system Settings, then sends the
   * device home. Off, starting location makes Google Play services ask for it. A run that calls it
   * leaves it on when it ends.
   */
  setLocationAccuracy(on: boolean): Promise<void>;
  /**
   * For `ms`, answers each Google Play services Location Accuracy prompt that shows with `button`,
   * and resolves how many showed. For a scenario with `knownDialogs: "leave"`.
   */
  answerLocationAccuracyPrompts(button: "No thanks" | "Turn on", ms: number): Promise<number>;
};

/** The system appearances a scenario can put the device in. */
type Appearance = "light" | "dark";

/** agent-device cannot read the appearance back, so a run that changed it ends in this one. */
const defaultAppearance: Appearance = "light";

/** A scenario file's default export: one behaviour the user sees, as named steps over the driver. */
export type Scenario = {
  description: string;
  /** testID of the first screen. The runner opens the app and waits for it before step 1. */
  startsAt: string;
  /**
   * How a cleared app meets first run. `done` (the default) finishes it before step 1 through the
   * development build's `dev/first-run-done` link, as a driver who accepted onboarding and
   * finished car setup would have, so the app opens on the tabs. `shown` leaves the new install's
   * onboarding up, for scenarios of first run itself.
   */
  firstRun?: FirstRun;
  /**
   * What the driver does when a known system dialog (`knownDialogs`) covers a step: `accept` (the
   * default) answers it as the emulator's usual setup would; `leave` never answers it, for a
   * scenario that answers it itself, such as declining the Location Accuracy prompt.
   */
  knownDialogs?: "accept" | "leave";
  steps: readonly { name: string; run: (app: Driver) => Promise<void> }[];
};

/** How a scenario meets first run: finished before it starts, or shown. */
type FirstRun = "done" | "shown";

/** A step that finished. `screenshot` is the file taken right after it, relative to the run folder. */
export type PassedStep = { name: string; durationMs: number; screenshot: string };
/** The step that stopped the run, with what the device showed at that moment (null if it could not be captured). */
export type StoppedStep = {
  name: string;
  durationMs: number;
  error: string;
  screenshot: string | null;
  snapshot: string | null;
};
/** How the run ended. Only "failed" says something about the app. */
type Outcome =
  | { outcome: "passed" }
  | { outcome: "failed"; failure: StoppedStep; skipped: string[] }
  | {
      outcome: "could-not-run";
      reason: string;
      failure: StoppedStep | null;
      skipped: string[];
      /** Set when no retry and no later scenario can run either, so the run stops here. */
      stopsRun: boolean;
    };
/** The attempt that could not run, which a second attempt repeats: its reason and its run folder. */
type FirstAttempt = { reason: string; runId: string };
/** What the runner learns about the run as it goes. Paths are relative to the run folder. */
type Facts = {
  scenario: string;
  description: string | null;
  runId: string;
  commit: string | null;
  dirty: boolean | null;
  device: string | null;
  startedAt: string;
  steps: PassedStep[];
  videos: string[];
  logs: string[];
  /** Set when this run is the second attempt of a scenario that could not run. */
  firstAttempt: FirstAttempt | null;
  /** Each known system dialog the driver accepted, with the step it covered (see `knownDialogs`). */
  acceptedDialogs: AcceptedDialog[];
};

/** A known system dialog the driver accepted: which one, the button, and the step it covered. */
export type AcceptedDialog = { dialog: string; button: string; step: string };
/** report.json, and what index.html shows. */
export type Report = Outcome & Facts & { durationMs: number };

const exitCodes = {
  passed: 0,
  failed: 1,
  "could-not-run": 2,
} as const satisfies Record<Report["outcome"], number>;

/** A fault outside the app's behaviour: the environment, the device, or the tools. The run says nothing about the app. */
class CouldNotRun extends Error {}

/**
 * A fault no retry and no later scenario gets past, such as a screen recording agent-device can no
 * longer reattach. The run stops at it.
 */
class StopsRun extends CouldNotRun {}

/**
 * agent-device's answer to `record start` or `record stop` when its session state holds a
 * recording an emulator that died left behind. Every later recording fails the same way.
 */
const recordingStuck = "Screen recording cannot be reattached";

/** agent-device failure reasons that mean the app did not show what the step expected. */
const expectationReasons = new Set([
  "wait_target_absent",
  "wait_target_present",
  "wait_deadline_exceeded",
  "selector_not_found",
  "predicate_failed",
]);

const repo = path.resolve(import.meta.dirname, "..");
const progress = (text: string) => process.stderr.write(`[scenario] ${text}\n`);

/** Narrows parsed JSON to an object whose keys can be read. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads a nested value from parsed JSON, or undefined when any key on the way is missing. */
function at(value: unknown, ...keys: string[]): unknown {
  return keys.reduce<unknown>((node, key) => (isRecord(node) ? node[key] : undefined), value);
}

/** The message of anything thrown. */
function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/** Runs a program and resolves its stdout as bytes, for binary output such as a database file. */
function execBinary(program: string, args: readonly string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { cwd: repo, stdio: ["ignore", "pipe", "pipe"] });
    const chunks: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.on("error", (error) => reject(new CouldNotRun(error.message)));
    child.on("close", (code) =>
      code === 0
        ? resolve(Buffer.concat(chunks))
        : reject(new CouldNotRun(`${program} ${args.join(" ")} exited ${code}.`)),
    );
  });
}

type Exited = { code: number | null; stdout: string; stderr: string; timedOut: boolean };
/** Runs a program to completion and never rejects. A spawn error comes back as code null with the error in stderr. */
function exec(program: string, args: readonly string[], timeoutMs: number): Promise<Exited> {
  return new Promise((resolve) => {
    const child = spawn(program, args, { cwd: repo, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: null, stdout, stderr: error.message, timedOut });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
  });
}

type Reply =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; code: string; reason: string | undefined; message: string };
/** Parses agent-device's `--json` output. Null when it printed something else, such as a wrapper error. */
function parseReply(stdout: string): Reply | null {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (at(value, "success") === true) {
    const data = at(value, "data");
    return { ok: true, data: isRecord(data) ? data : {} };
  }
  const code = at(value, "error", "code");
  const message = at(value, "error", "message");
  const reason = at(value, "error", "details", "reason");
  if (typeof code !== "string" || typeof message !== "string") return null;
  return { ok: false, code, message, reason: typeof reason === "string" ? reason : undefined };
}

/**
 * Binds the agent-device command. The returned function runs one subcommand with `--json` and resolves
 * with its data. It throws a plain Error when the app did not show what was asked (the step failed),
 * and CouldNotRun for everything else.
 */
function agentDevice(command: string) {
  return async (args: readonly string[], timeoutMs = 60_000) => {
    const result = await exec(command, [...args, "--json"], timeoutMs);
    const reply = parseReply(result.stdout);
    if (reply?.ok) return reply.data;
    const what = `agent-device ${args[0]}`;
    if (
      `${reply?.ok === false ? reply.message : ""} ${result.stderr} ${result.stdout}`.includes(
        recordingStuck,
      )
    )
      throw new StopsRun(
        `${what} answered "${recordingStuck}": agent-device's session state still holds a recording from an emulator that died, so no scenario can record and no retry helps. It lives outside this repo, in screen-recording.resource.json in the agent-device session folder (for T3 Code, ~/.t3/userdata/device/agent-device/sessions/<session>/). Clear it there, or open a fresh device session, then rerun.`,
      );
    if (reply === null) {
      const output = (result.stderr || result.stdout).trim().slice(-800) || "no output";
      throw new CouldNotRun(
        result.timedOut
          ? `${what} did not answer within ${timeoutMs / 1000}s. Check the emulator in the Device panel, then rerun.`
          : `${what} exited ${result.code}: ${output}`,
      );
    }
    // Android logs "Invalid DOWN event - pointers already down": the emulator's input state is stuck.
    if (reply.message.includes("Touch injection was refused"))
      throw new CouldNotRun(
        `The emulator refused touch input (${reply.code}: ${reply.message}). Its touch state is stuck. Restart the emulator (device_close with shutdown: true, then device_open), then rerun.`,
      );
    if (reply.code === "AMBIGUOUS_MATCH" || expectationReasons.has(reply.reason ?? ""))
      throw new Error(reply.message);
    throw new CouldNotRun(`${what} failed with ${reply.code}: ${reply.message}`);
  };
}
type AgentDevice = ReturnType<typeof agentDevice>;

/**
 * System dialogs that can cover the app through no action of a scenario, and the button that
 * answers them as the emulator's usual setup would. Only these are ever answered by the driver.
 * Google Play services' Location Accuracy prompt shows when location starts while the device's
 * "Location Accuracy" setting is off, which an emulator restart resets.
 */
const knownDialogs = [
  {
    name: "Google Play services' Location Accuracy prompt",
    panel: "com.google.android.gms:id/parentPanel",
    text: "your device will need to use Location Accuracy",
    button: "Turn on",
  },
] as const;

/** Whether an element's text satisfies an expectation: equal to a string, or matching a pattern. */
function textMatches(actual: string, expected: string | RegExp) {
  return typeof expected === "string" ? actual === expected : expected.test(actual);
}

/**
 * The link that finishes first run in a development build (see openDevLink), on the scheme the
 * launch link uses.
 */
function firstRunDoneLink(launchUrl: string) {
  return `${new URL(launchUrl).protocol}//dev/first-run-done`;
}

/**
 * The driver a scenario's steps receive. Selectors are always testIDs. `app` is the app links
 * open in and the link it launches with. `firstRun` is how a cleared app meets first run.
 * `onAppearance` runs before each appearance change.
 */
function makeDriver(
  device: AgentDevice,
  app: { appId: string; launchUrl: string },
  adb: { path: string; serial: string; runDir: string },
  firstRun: FirstRun,
  answersKnownDialogs: boolean,
  onAppearance: () => void,
  onLocationAccuracy: () => void,
  onDialogAccepted: (dialog: string, button: string) => void,
): Driver {
  /** Runs adb against the bound device and resolves its stdout. Anything but exit 0 could not run. */
  const shell = async (args: readonly string[]) => {
    const result = await exec(adb.path, ["-s", adb.serial, ...args], 60_000);
    if (result.code !== 0)
      throw new CouldNotRun(`adb ${args.join(" ")} exited ${result.code}: ${result.stderr.trim()}`);
    return result.stdout;
  };
  const selector = (id: string) => `id=${JSON.stringify(id)}`;
  /** The app's cache folder on shared storage, which `external-cache` names. */
  const externalCache = `/sdcard/Android/data/${app.appId}/cache`;
  /** The element's text now, or null when it is not on screen. */
  const textOf = async (id: string) => {
    try {
      const text = at(await device(["get", "text", selector(id)]), "text");
      return typeof text === "string" ? text : null;
    } catch (error) {
      if (error instanceof CouldNotRun) throw error;
      return null;
    }
  };
  /** The known system dialog (`knownDialogs`) in front now, matched by its package's panel, its text and its button, or undefined. */
  const shownKnownDialog = async () => {
    const nodes = at(await device(["snapshot", "--force-full"]), "nodes");
    const shown = Array.isArray(nodes) ? nodes : [];
    const has = (key: string, value: string) =>
      shown.some((node) => {
        const field = at(node, key);
        return typeof field === "string" && field.includes(value);
      });
    return knownDialogs.find(
      ({ panel, text, button }) =>
        has("identifier", panel) && has("label", text) && has("label", button),
    );
  };
  /** Taps `button` on a dialog in front with this panel, then waits for the dialog to go, since a tap while it closes goes nowhere. */
  const pressAndAwaitGone = async (panel: string, button: string) => {
    await device(["press", `label=${JSON.stringify(button)}`]);
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      const gone = await device(["is", "absent", selector(panel)]).then(
        () => true,
        (error: unknown) => {
          if (error instanceof CouldNotRun) throw error;
          return false;
        },
      );
      if (gone) break;
      await sleep(250);
    }
    await sleep(500);
  };
  /**
   * Answers a known system dialog when one is in front and the scenario lets the driver, and
   * resolves whether it did. Anything else is left alone.
   */
  const answerKnownDialog = async () => {
    if (!answersKnownDialogs) return false;
    const dialog = await shownKnownDialog();
    if (!dialog) return false;
    await pressAndAwaitGone(dialog.panel, dialog.button);
    progress(`accepted ${dialog.name} with "${dialog.button}"`);
    onDialogAccepted(dialog.name, dialog.button);
    return true;
  };
  /**
   * Runs an expectation, and when it fails because a known system dialog covers the app, answers
   * that dialog and runs it once more. Any other failure, and a second one, stands.
   */
  const pastKnownDialogs = async <T>(expect: () => Promise<T>): Promise<T> => {
    try {
      return await expect();
    } catch (error) {
      if (error instanceof CouldNotRun || !(await answerKnownDialog())) throw error;
      return expect();
    }
  };
  /** How long an action waits for its target, which a screen just navigated to may not show yet. */
  const targetWaitMs = 5_000;
  /**
   * Waits for the element an action is about to act on. One that never appears fails the step;
   * a tool or device fault still could not run.
   */
  const target = async (id: string) => {
    try {
      await pastKnownDialogs(() =>
        device(["wait", selector(id), String(targetWaitMs)], targetWaitMs + 30_000),
      );
    } catch (error) {
      if (error instanceof CouldNotRun) throw error;
      throw new Error(
        `${id} never appeared within ${targetWaitMs / 1000}s, so it could not be acted on.`,
      );
    }
  };
  /** `waitForText` without the known-dialog retry. */
  const waitForTextOnce = async (id: string, text: string | RegExp, timeoutMs: number) => {
    const deadline = Date.now() + timeoutMs;
    let last = await textOf(id);
    while (last === null || !textMatches(last, text)) {
      if (Date.now() > deadline)
        throw new Error(
          `${id} did not show ${String(text)} within ${timeoutMs / 1000}s. Last seen: ${last === null ? "not on screen" : JSON.stringify(last)}.`,
        );
      await sleep(250);
      last = await textOf(id);
    }
  };
  /** `expectText` without the known-dialog retry. */
  const expectTextOnce = async (id: string, text: string | RegExp) => {
    const actual = await textOf(id);
    if (actual === null || !textMatches(actual, text))
      throw new Error(
        `${id} should show ${String(text)} but shows ${actual === null ? "nothing (not on screen)" : JSON.stringify(actual)}.`,
      );
  };
  return {
    async setAppearance(mode) {
      onAppearance();
      await device(["settings", "appearance", mode]);
      // The app redraws after Android delivers the configuration change; nothing on screen marks the end.
      await sleep(1_500);
    },
    async waitFor(id, timeoutMs = 10_000) {
      await pastKnownDialogs(() =>
        device(["wait", selector(id), String(timeoutMs)], timeoutMs + 30_000),
      );
    },
    async press(id) {
      await target(id);
      await device(["press", selector(id)]);
    },
    async pressAbove(id) {
      await target(id);
      const rect = at(await device(["get", "attrs", selector(id)]), "node", "rect");
      const [x, y, width] = ["x", "y", "width"].map((key) => at(rect, key));
      if (typeof x !== "number" || typeof y !== "number" || typeof width !== "number")
        throw new CouldNotRun(`agent-device gave no position for ${id}.`);
      await device(["press", String(Math.round(x + width / 2)), String(Math.max(0, y - 80))]);
    },
    async expectVisible(id) {
      await device(["is", "visible", selector(id)]);
    },
    async expectAbsent(id) {
      await device(["is", "absent", selector(id)]);
    },
    async expectEnabled(id, enabled) {
      await device(["is", "exists", `${selector(id)} enabled=${enabled}`]);
    },
    async attribute(id, name) {
      await target(id);
      const value = at(await device(["get", "attrs", selector(id)]), "node", name);
      return typeof value === "string" || typeof value === "number" || typeof value === "boolean"
        ? value
        : null;
    },
    async waitForOtherApp(timeoutMs = 15_000) {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const nodes = at(await device(["snapshot", "--force-full"]), "nodes");
        const packages = (Array.isArray(nodes) ? nodes : []).map((node) => at(node, "bundleId"));
        // System UI's status bar is always there; anything else that is not this app is in front.
        if (
          !packages.includes(app.appId) &&
          packages.some((name) => typeof name === "string" && name !== "com.android.systemui")
        )
          return;
        if (Date.now() > deadline)
          throw new Error(
            `No other app came in front of ${app.appId} within ${timeoutMs / 1000}s.`,
          );
        await sleep(500);
      }
    },
    async openLink(url) {
      await device(["open", app.appId, url]);
    },
    async readText(id) {
      const text = await textOf(id);
      if (text === null) throw new Error(`${id} is not on screen, so it has no text to read.`);
      return text;
    },
    async relaunch(waitForId) {
      await device(["open", app.appId, app.launchUrl, "--relaunch"], 180_000);
      await this.waitFor(waitForId, 60_000);
    },
    async waitForText(id, text, timeoutMs = 10_000) {
      await pastKnownDialogs(() => waitForTextOnce(id, text, timeoutMs));
    },
    async expectText(id, text) {
      await pastKnownDialogs(() => expectTextOnce(id, text));
    },
    async idle(ms) {
      await sleep(ms);
    },
    async back() {
      await device(["back", "--system"]);
    },
    async goHome() {
      await device(["home"]);
    },
    async returnToApp() {
      await device(["open", app.appId]);
    },
    async scrollTo(id) {
      await device(["scroll", "down", "0.5", "--until", selector(id), "--max-passes", "12"]);
      await device(["is", "visible", selector(id)]);
    },
    async answerDialog(button, timeoutMs = 10_000) {
      await device(["alert", "wait", String(timeoutMs)], timeoutMs + 30_000);
      await device(["press", `label=${JSON.stringify(button)}`]);
    },
    async expectDialog(text, timeoutMs = 10_000) {
      await device(["alert", "wait", String(timeoutMs)], timeoutMs + 30_000);
      const alert = at(await device(["alert", "get"]), "alert");
      const buttons = at(alert, "buttons");
      // agent-device reports an Android dialog's message as its title and its title as a button.
      const texts = [
        at(alert, "title"),
        at(alert, "message"),
        ...(Array.isArray(buttons) ? buttons : []),
      ].filter((candidate): candidate is string => typeof candidate === "string");
      if (!texts.includes(text))
        throw new Error(
          `The dialog should show ${JSON.stringify(text)} but shows ${JSON.stringify(texts)}.`,
        );
    },
    async setPermission(action, permission) {
      await device(["settings", "permission", action, permission, "--app", app.appId]);
    },
    async waitForLabel(text, timeoutMs = 10_000) {
      await device(
        ["wait", `label=${JSON.stringify(text)}`, String(timeoutMs)],
        timeoutMs + 30_000,
      );
    },
    async pressText(text, timeoutMs = 10_000) {
      await this.waitForLabel(text, timeoutMs);
      await device(["press", `label=${JSON.stringify(text)}`]);
    },
    async openNotifications() {
      await device(["swipe", "640", "5", "640", "1600"]);
      await sleep(1_000);
    },
    async setLocation(latitude, longitude) {
      await shell(["emu", "geo", "fix", String(longitude), String(latitude)]);
    },
    async clearLog() {
      await shell(["logcat", "-c"]);
    },
    async logCount(text) {
      return (await shell(["logcat", "-d"])).split("\n").filter((line) => line.includes(text))
        .length;
    },
    async foregroundServices() {
      const dump = await shell(["shell", "dumpsys", "activity", "services", app.appId]);
      // Each record starts "* ServiceRecord{... <package>/<class>}"; a running foreground one has
      // "isForeground=true ... foregroundNoti=Notification(channel=<channel> ...".
      return dump
        .split("* ServiceRecord{")
        .slice(1)
        .flatMap((record) => {
          const service = /\/([\w.$]+)/.exec(record)?.[1];
          const channel = /isForeground=true[^\n]*channel=([^ )]+)/.exec(record)?.[1];
          return service && channel ? [{ service, channel }] : [];
        });
    },
    async notifications() {
      const dump = await shell(["shell", "dumpsys", "notification", "--noredact"]);
      return dump
        .split("NotificationRecord(")
        .slice(1)
        .filter((record) => record.includes(`pkg=${app.appId}`))
        .map((record) => ({
          title: /android\.title=String \(([^)]*)\)/.exec(record)?.[1] ?? "",
          text: /android\.text=String \(([^)]*)\)/.exec(record)?.[1] ?? "",
        }));
    },
    async pullDatabase(name) {
      const dir = path.join(adb.runDir, name);
      await mkdir(dir, { recursive: true });
      for (const file of ["wayborne.db", "wayborne.db-wal", "wayborne.db-shm"]) {
        const result = await execBinary(adb.path, [
          "-s",
          adb.serial,
          "exec-out",
          "run-as",
          app.appId,
          "cat",
          `files/SQLite/${file}`,
        ]);
        await writeFile(path.join(dir, file), result);
      }
      return path.join(dir, "wayborne.db");
    },
    async listAppFiles(folder) {
      const listing =
        folder === "external-cache"
          ? await shell(["shell", "ls", "-1", externalCache]).catch(() => "")
          : await shell(["shell", "run-as", app.appId, "ls", "-1", folder]);
      return listing
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "")
        .toSorted();
    },
    async pullAppFile(appPath, name) {
      const external = appPath.startsWith("external-cache/");
      const bytes = await execBinary(adb.path, [
        "-s",
        adb.serial,
        "exec-out",
        ...(external
          ? ["cat", `${externalCache}/${appPath.slice("external-cache/".length)}`]
          : ["run-as", app.appId, "cat", appPath]),
      ]);
      const file = path.join(adb.runDir, name);
      await writeFile(file, bytes);
      return file;
    },
    async pushText(name, text, to) {
      const local = path.join(adb.runDir, name);
      await writeFile(local, text);
      if (to === "downloads") {
        await shell(["push", local, `/sdcard/Download/${name}`]);
        // The picker lists what the media store knows, so the new file is indexed first.
        await shell([
          "shell",
          "content",
          "call",
          "--uri",
          "content://media",
          "--method",
          "scan_file",
          "--arg",
          `/sdcard/Download/${name}`,
        ]).catch(() => "");
        return;
      }
      const staged = `/data/local/tmp/${name}`;
      await shell(["push", local, staged]);
      await shell(["shell", "chmod", "644", staged]);
      await shell(["shell", "run-as", app.appId, "mkdir", "-p", "files"]);
      await shell(["shell", "run-as", app.appId, "cp", staged, `files/${name}`]);
      await shell(["shell", "rm", staged]);
    },
    async clearAppData(waitForId) {
      await device(["settings", "clear-app-state", app.appId]);
      if (firstRun === "shown") return this.relaunch(waitForId);
      await this.relaunch("onboarding");
      await this.openLink(firstRunDoneLink(app.launchUrl));
      await this.waitFor(waitForId, 30_000);
    },
    async pickFile(name, timeoutMs = 15_000) {
      await this.waitForLabel(name, timeoutMs);
      const rect = at(
        await device(["get", "attrs", `label=${JSON.stringify(name)}`]),
        "node",
        "rect",
      );
      const [x, y, width, height] = ["x", "y", "width", "height"].map((key) => at(rect, key));
      if (
        typeof x !== "number" ||
        typeof y !== "number" ||
        typeof width !== "number" ||
        typeof height !== "number"
      )
        throw new CouldNotRun(`agent-device gave no position for the file ${name}.`);
      await device([
        "press",
        String(Math.round(x + width / 2)),
        String(Math.round(y + height / 2)),
        "--hold-ms",
        "80",
      ]);
    },
    async setLocationAccuracy(on) {
      onLocationAccuracy();
      await setLocationAccuracy(device, on);
    },
    async answerLocationAccuracyPrompts(button, ms) {
      const [prompt] = knownDialogs;
      const deadline = Date.now() + ms;
      let shown = 0;
      while (Date.now() < deadline) {
        if ((await shownKnownDialog()) === prompt) {
          shown += 1;
          progress(`answered the Location Accuracy prompt with "${button}" (${shown})`);
          await pressAndAwaitGone(prompt.panel, button);
        } else await sleep(300);
      }
      return shown;
    },
  };
}

/** Google's Location Accuracy page in system Settings, and its switch. */
const locationAccuracyPage = {
  app: "com.google.android.gms",
  activity: "com.google.android.gms/.location.settings.LocationAccuracyNonwearableActivity",
  toggle: 'id="android:id/switch_widget"',
};

/**
 * Turns Location Accuracy on or off on its page and checks the switch shows it, then sends the
 * device home. Measured on the emulator: off, Android's network location provider is disabled.
 */
async function setLocationAccuracy(device: AgentDevice, on: boolean) {
  const { app, activity, toggle } = locationAccuracyPage;
  await device(["open", app, "--activity", activity]);
  await device(["wait", toggle, "10000"], 40_000);
  const checked = async () =>
    at(await device(["get", "attrs", toggle]), "node", "checked") === true;
  if ((await checked()) !== on) {
    await device(["press", toggle]);
    await sleep(1_000);
  }
  if ((await checked()) !== on)
    throw new CouldNotRun(`Location Accuracy did not turn ${on ? "on" : "off"} on its page.`);
  await device(["home"]);
}

const scenarioFolder = path.join(repo, "scenarios");

/** Every scenario's name, in file order. */
function scenarioNames() {
  return readdirSync(scenarioFolder)
    .filter((entry) => entry.endsWith(".ts"))
    .map((entry) => entry.replace(/\.ts$/, ""))
    .toSorted();
}

/** Reads the scenario file and checks its default export has the Scenario shape. */
async function loadScenario(name: string): Promise<Scenario> {
  const file = path.join(scenarioFolder, `${name}.ts`);
  if (!/^[a-z0-9-]+$/.test(name) || !existsSync(file))
    throw new CouldNotRun(
      `No scenario named "${name}". Pick one of: ${scenarioNames().join(", ")}.`,
    );
  const loaded: unknown = await import(pathToFileURL(file).href);
  const scenario = at(loaded, "default");
  if (isScenario(scenario)) return scenario;
  throw new CouldNotRun(
    `${path.relative(repo, file)} must default-export { description, startsAt, steps } (see the Scenario type in scripts/scenario.ts).`,
  );
}

/** Runtime check of a scenario module's default export. The compiler already checks scenarios with `satisfies Scenario`. */
function isScenario(value: unknown): value is Scenario {
  const steps = at(value, "steps");
  const firstRun = at(value, "firstRun");
  const answers = at(value, "knownDialogs");
  return (
    typeof at(value, "description") === "string" &&
    typeof at(value, "startsAt") === "string" &&
    (firstRun === undefined || firstRun === "done" || firstRun === "shown") &&
    (answers === undefined || answers === "accept" || answers === "leave") &&
    Array.isArray(steps) &&
    steps.every(
      (step) => typeof at(step, "name") === "string" && typeof at(step, "run") === "function",
    )
  );
}

/** The SDK's adb: under ANDROID_HOME, ANDROID_SDK_ROOT or ~/Android/Sdk, as mobile-install finds it. */
function findAdb() {
  const adb = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(homedir(), "Android/Sdk"),
  ]
    .filter((dir): dir is string => dir !== undefined && dir !== "")
    .map((dir) => path.join(dir, "platform-tools/adb"))
    .find((file) => existsSync(file));
  if (adb === undefined)
    throw new CouldNotRun(
      "No adb under ANDROID_HOME, ANDROID_SDK_ROOT or ~/Android/Sdk. Install the Android SDK platform tools, then rerun.",
    );
  return adb;
}

/** The one device the agent-device command is bound to, which must be a booted Android device. */
async function boundDevice(device: AgentDevice) {
  const devices = at(await device(["devices"]), "devices");
  const booted = (Array.isArray(devices) ? devices : []).filter(
    (entry) => at(entry, "booted") === true && at(entry, "platform") === "android",
  );
  const [only, ...others] = booted;
  const serial = at(only, "id");
  if (typeof serial === "string" && others.length === 0)
    return { serial, name: `${String(at(only, "name"))} (${serial})` };
  throw new CouldNotRun(
    booted.length === 0
      ? "The agent-device command has no booted Android device. Call device_open in T3 Code, then rerun with the command it returns."
      : "The agent-device command sees several booted devices. Call device_open for one device and rerun with that command.",
  );
}

/** Runs `mobile:install` for the device and returns the app id, the launch link and its log file. */
async function installDevClient(serial: string) {
  const result = await exec(
    process.execPath,
    [
      "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
      "scripts/mobile-install.ts",
      "android",
      serial,
    ],
    30 * 60_000,
  );
  const line = result.stdout.trim().split("\n").at(-1) ?? "";
  let value: unknown = null;
  try {
    value = JSON.parse(line);
  } catch {}
  const log = at(value, "log");
  const appId = at(value, "package");
  const launchUrl = at(value, "launchUrl");
  const did = at(value, "did");
  if (at(value, "state") === "ready" && typeof appId === "string" && typeof launchUrl === "string")
    return { appId, launchUrl, did: String(did), log: typeof log === "string" ? log : null };
  const reason = at(value, "reason");
  throw new CouldNotRun(
    `Installing the dev client failed: ${typeof reason === "string" ? reason : (result.stderr || line).slice(-800)}. See install.log, fix that, then rerun.`,
  );
}

/**
 * Whether anything listens on the TCP port, read from the kernel's socket tables. Without them
 * (not Linux) it answers true and the HTTP probe decides, with its timeout.
 */
async function isListening(port: number) {
  const tables = await Promise.all(
    ["/proc/net/tcp", "/proc/net/tcp6"].map((file) => readFile(file, "utf8").catch(() => null)),
  );
  if (tables.every((table) => table === null)) return true;
  const local = `:${port.toString(16).toUpperCase().padStart(4, "0")}`;
  // Each row is "sl local_address rem_address st ...", and state 0A is LISTEN.
  return tables.some((table) =>
    (table ?? "")
      .split("\n")
      .map((row) => row.trim().split(/\s+/))
      .some(([, address, , state]) => address?.endsWith(local) && state === "0A"),
  );
}

/**
 * What answers on the port. A port nothing listens on is "nothing" at once: under WSL mirrored
 * networking a connection to a closed loopback port hangs instead of refusing, so the HTTP probe
 * only runs on a listening port, still with a short timeout.
 */
async function probeMetro(port: number): Promise<"metro" | "nothing" | { other: string }> {
  if (!(await isListening(port))) return "nothing";
  try {
    const response = await fetch(`http://127.0.0.1:${port}/status`, {
      signal: AbortSignal.timeout(2_000),
    });
    const body = await response.text();
    return body === "packager-status:running"
      ? "metro"
      : { other: `HTTP ${response.status}: ${body.slice(0, 120).trim()}` };
  } catch {
    return "nothing";
  }
}

/** Starts `pnpm dev:client` in its own process group with output in `logFile`, and waits until it answers. */
async function startMetro(port: number, logFile: string) {
  const out = openSync(logFile, "w");
  const child = spawn("pnpm", ["run", "dev:client"], {
    cwd: repo,
    stdio: ["ignore", out, out],
    // Its own group, so stopping it also stops the expo child that owns the port.
    detached: true,
  });
  let exited = false;
  child.on("exit", () => (exited = true));
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline && !exited) {
    if ((await probeMetro(port)) === "metro") return child;
    await sleep(250);
  }
  const tail = (await readFile(logFile, "utf8")).trim().split("\n").slice(-15).join("\n");
  stopMetro(child);
  throw new CouldNotRun(
    `Metro did not come up on port ${port}${exited ? " (it exited)" : " within 120s"}. Last lines of metro.log:\n${tail}`,
  );
}

/** Stops a Metro this run started, by its process group. Never called for a Metro the run found running. */
function stopMetro(child: ChildProcess) {
  if (child.pid === undefined || child.exitCode !== null) return;
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {}
}

/** Waits for a stopped Metro's port to close, then kills the group outright if it has not. */
async function awaitMetroGone(child: ChildProcess, port: number) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline && (await probeMetro(port)) !== "nothing") await sleep(250);
  if (child.pid !== undefined && (await probeMetro(port)) !== "nothing")
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {}
}

/** Checks Metro serves this checkout, then builds the exact bundle the dev client will ask for, so the app opens on a warm bundle. */
async function warmBundle(port: number) {
  const manifest: unknown = await fetch(`http://127.0.0.1:${port}/`, {
    headers: { "expo-platform": "android", accept: "application/expo+json,application/json" },
    signal: AbortSignal.timeout(30_000),
  })
    .then((response) => response.json())
    .catch(() => null);
  const root = at(manifest, "extra", "expoClient", "_internal", "projectRoot");
  const bundleUrl = at(manifest, "launchAsset", "url");
  if (typeof bundleUrl !== "string")
    throw new CouldNotRun(
      `Metro on port ${port} returned no Android manifest. See metro.log, stop that Metro if this run did not start it, then rerun.`,
    );
  if (root !== repo)
    throw new CouldNotRun(
      `Metro on port ${port} serves ${String(root)}, not this checkout. Stop that Metro, then rerun.`,
    );
  const response = await fetch(bundleUrl, { signal: AbortSignal.timeout(300_000) }).catch(
    (error: unknown) => {
      throw new CouldNotRun(`Metro did not finish the Android bundle: ${messageOf(error)}`);
    },
  );
  const body = await response.text();
  if (!response.ok)
    throw new CouldNotRun(
      `Metro could not build the Android bundle (HTTP ${response.status}): ${body.slice(0, 1_000)}. Fix the build error, then rerun.`,
    );
}

/** Commit and dirtiness of the checkout, or nulls outside git. */
async function gitState() {
  const head = await exec("git", ["rev-parse", "HEAD"], 10_000);
  const status = await exec("git", ["status", "--porcelain"], 10_000);
  return {
    commit: head.code === 0 ? head.stdout.trim() : null,
    dirty: status.code === 0 ? status.stdout.trim() !== "" : null,
  };
}

/** A file-name-safe slug of a step name. */
function slug(text: string) {
  return text
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-|-$/g, "")
    .slice(0, 60);
}

/**
 * Saves what the device shows now into the run folder `dir`: a screenshot and the text
 * accessibility tree. Each is null when it cannot be captured.
 */
async function captureEvidence(command: string, device: AgentDevice, dir: string, base: string) {
  const screenshot = await device(["screenshot", path.join(dir, `${base}.png`)]).then(
    () => `${base}.png`,
    () => null,
  );
  const tree = await exec(command, ["snapshot", "--force-full"], 60_000);
  const snapshot = tree.code === 0 ? `${base}.snapshot.txt` : null;
  if (snapshot) await writeFile(path.join(dir, snapshot), tree.stdout);
  return { screenshot, snapshot };
}

/**
 * Stops a screen recording a dead run left open, which would make every later `record start`
 * fail. "No active recording" is the normal answer; any other failure means this scenario could
 * not run, with agent-device's reason.
 */
async function stopStaleRecording(device: AgentDevice) {
  try {
    await device(["record", "stop"], 180_000);
    progress("stopped a screen recording an earlier run left open");
  } catch (error) {
    if (!messageOf(error).includes("no active recording")) throw error;
  }
}

/**
 * Puts the device in a known state: the home screen in front, so no notification shade, quick
 * settings, app switcher, system dialog, share sheet or picker covers what comes next. Measured on
 * the emulator: `home` closes a fully pulled shade, and the app switcher. Runs before a scenario
 * opens the app and after every scenario ends, whatever its outcome.
 */
async function resetDevice(device: AgentDevice) {
  await device(["home"]);
}

/**
 * Clears the app's data, so every run starts as a fresh install would, then opens the app through
 * the launch link, starts the recording into `video`, and waits for the first screen. With
 * `firstRun` done that is onboarding, and the dev link that finishes first run then opens the tabs
 * before the wait for `startsAt`.
 * When the first screen never comes, the screen decides: another app or a system surface in
 * front, or the app in front with nothing of its own drawn or a dev-client load error, could not
 * run, and the reason names what was on screen; anything else is the app's own behaviour (failed).
 */
async function openApp(
  device: AgentDevice,
  driver: Driver,
  app: { appId: string; launchUrl: string },
  startsAt: string,
  firstRun: FirstRun,
  video: string,
  onRecording: () => void,
) {
  await resetDevice(device);
  await device(["settings", "clear-app-state", app.appId]);
  await device(["open", app.appId, app.launchUrl, "--relaunch"], 180_000);
  await stopStaleRecording(device);
  await device(["record", "start", video]);
  onRecording();
  try {
    await driver.waitFor(firstRun === "done" ? "onboarding" : startsAt, 60_000);
  } catch (error) {
    if (error instanceof CouldNotRun) throw error;
    const nodes = at(await device(["snapshot", "--force-full"]), "nodes");
    const shown = Array.isArray(nodes) ? nodes : [];
    const appNodes = shown.filter((node) => at(node, "bundleId") === app.appId);
    if (appNodes.length === 0) {
      // The status bar is always System UI's, so its nodes are named only when nothing else shows.
      const packages = [
        ...new Set(
          shown.map((node) => at(node, "bundleId")).filter((id) => typeof id === "string"),
        ),
      ];
      const labels = shown
        .map((node) => at(node, "label"))
        .filter((label): label is string => typeof label === "string" && label.length > 0)
        .slice(0, 6);
      throw new CouldNotRun(
        `The app was not in front 60s after opening. On screen instead: ${packages.join(", ") || "nothing readable"} (${JSON.stringify(labels)}), such as the notification shade, a system dialog or another app. Check the device, then rerun.`,
      );
    }
    const loadError = appNodes
      .map((node) => at(node, "label"))
      .find(
        (label): label is string =>
          typeof label === "string" &&
          /problem loading the project|unable to load script|could not connect to development server/i.test(
            label,
          ),
      );
    if (loadError)
      throw new CouldNotRun(
        `The dev client could not load the bundle: "${loadError}". Check metro.log, then rerun.`,
      );
    if (!appNodes.some((node) => typeof at(node, "identifier") === "string"))
      throw new CouldNotRun(
        `The app was in front but drew nothing of its own within 60s, so its bundle never ran. Check metro.log and that the emulator reaches Metro at 10.0.2.2, then rerun.`,
      );
    throw error;
  }
  if (firstRun === "shown") return;
  await driver.openLink(firstRunDoneLink(app.launchUrl));
  await driver.waitFor(startsAt, 30_000);
}

/** What every scenario of one invocation shares: the device, the installed app, and the logs of their setup. */
type Shared = {
  command: string;
  device: AgentDevice;
  deviceName: string;
  /** The device's adb serial, and the adb the runner found, for what agent-device cannot do. */
  serial: string;
  adb: string;
  app: { appId: string; launchUrl: string };
  installLog: string | null;
  metroLog: string;
};

/**
 * Runs one scenario on the shared setup, or reports it could not run when `shared` is the reason
 * setup failed. `firstAttempt` is set when this run repeats one that could not run. Writes its run
 * folder and returns its report. Never throws.
 */
async function runScenario(
  name: string,
  shared: Shared | { failed: string },
  firstAttempt: FirstAttempt | null,
): Promise<Report> {
  const startedAt = new Date();
  const runId = startedAt.toISOString().replaceAll(/[:.]/g, "-");
  const runDir = path.join(repo, "artifacts/scenarios", runId);
  await mkdir(runDir, { recursive: true });
  const facts: Facts = {
    scenario: name,
    description: null,
    runId,
    ...(await gitState()),
    device: "failed" in shared ? null : shared.deviceName,
    startedAt: startedAt.toISOString(),
    steps: [],
    videos: [],
    logs: [],
    firstAttempt,
    acceptedDialogs: [],
  };
  let recording = false;
  let appearanceChanged = false;
  let locationAccuracyChanged = false;
  /** The step running now, which a known dialog the driver answers is recorded against. */
  let currentStep = "";
  let outcome: Outcome;
  try {
    if ("failed" in shared) throw new CouldNotRun(shared.failed);
    const scenario = await loadScenario(name);
    facts.description = scenario.description;
    const { command, device, app } = shared;
    const firstRun = scenario.firstRun ?? "done";
    const driver = makeDriver(
      device,
      app,
      { path: shared.adb, serial: shared.serial, runDir },
      firstRun,
      scenario.knownDialogs !== "leave",
      () => {
        appearanceChanged = true;
      },
      () => {
        locationAccuracyChanged = true;
      },
      (dialog, button) => facts.acceptedDialogs.push({ dialog, button, step: currentStep }),
    );
    const steps = [
      {
        name:
          firstRun === "done"
            ? `Clear app data, open the app, finish first run and wait for ${scenario.startsAt}`
            : `Clear app data, open the app and wait for ${scenario.startsAt}`,
        run: () =>
          openApp(
            device,
            driver,
            app,
            scenario.startsAt,
            firstRun,
            path.join(runDir, "video.mp4"),
            () => {
              recording = true;
            },
          ),
      },
      ...scenario.steps,
    ];
    outcome = { outcome: "passed" };
    for (const [index, step] of steps.entries()) {
      const base = `${String(index + 1).padStart(2, "0")}-${slug(step.name)}`;
      const stepStart = Date.now();
      progress(`${name} step ${index + 1}/${steps.length}: ${step.name}`);
      currentStep = step.name;
      try {
        await step.run(driver);
        await device(["screenshot", path.join(runDir, `${base}.png`)]);
        facts.steps.push({
          name: step.name,
          durationMs: Date.now() - stepStart,
          screenshot: `${base}.png`,
        });
      } catch (error) {
        const failure = {
          name: step.name,
          durationMs: Date.now() - stepStart,
          error: messageOf(error),
          ...(await captureEvidence(command, device, runDir, base)),
        };
        const skipped = steps.slice(index + 1).map((later) => later.name);
        outcome =
          error instanceof CouldNotRun
            ? {
                outcome: "could-not-run",
                reason: failure.error,
                failure,
                skipped,
                stopsRun: error instanceof StopsRun,
              }
            : { outcome: "failed", failure, skipped };
        break;
      }
    }
  } catch (error) {
    // Anything that stops the run before or between steps is not the app's behaviour.
    outcome = {
      outcome: "could-not-run",
      reason: messageOf(error),
      failure: null,
      skipped: [],
      stopsRun: error instanceof StopsRun,
    };
  } finally {
    if (!("failed" in shared)) {
      const { device } = shared;
      if (recording) {
        const stopped = await device(["record", "stop"], 180_000).catch(() => null);
        const artifacts = at(stopped, "artifacts");
        for (const artifact of Array.isArray(artifacts) ? artifacts : []) {
          const file = at(artifact, "localPath");
          if (at(artifact, "artifactType") === "screen-recording" && typeof file === "string")
            facts.videos.push(path.relative(runDir, file));
        }
      }
      // A scenario that left the shade, a share sheet or a picker open must not cover the next one.
      await resetDevice(device).catch((error: unknown) =>
        progress(`could not send the device home after the run: ${messageOf(error)}`),
      );
      if (appearanceChanged) {
        progress(`setting the device back to ${defaultAppearance} appearance`);
        await device(["settings", "appearance", defaultAppearance]).catch(() => null);
      }
      if (locationAccuracyChanged) {
        progress("turning Location Accuracy back on");
        await setLocationAccuracy(device, true).catch((error: unknown) =>
          progress(`could not turn Location Accuracy back on: ${messageOf(error)}`),
        );
      }
      // Each run folder holds the setup logs as they stood when it ended.
      for (const [log, file] of [
        [shared.metroLog, "metro.log"],
        [shared.installLog, "install.log"],
      ] as const)
        if (
          log !== null &&
          (await copyFile(log, path.join(runDir, file)).then(
            () => true,
            () => false,
          ))
        )
          facts.logs.push(file);
    }
  }
  const report: Report = { ...facts, ...outcome, durationMs: Date.now() - startedAt.getTime() };
  await writeFile(path.join(runDir, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(
    path.join(runDir, "index.html"),
    await renderPage(report, (file) => readFile(path.join(runDir, file), "utf8")),
  );
  return report;
}

/**
 * Runs a scenario, and once more when it could not run, as a tool or device hiccup may stop one
 * run, unless the reason stops the whole run. Returns the report of the last attempt.
 */
async function runWithRetry(name: string, shared: Shared | { failed: string }) {
  const first = await runScenario(name, shared, null);
  if (first.outcome !== "could-not-run" || first.stopsRun) return first;
  progress(`${name} could not run (${first.reason}); running it once more`);
  return runScenario(name, shared, { reason: first.reason, runId: first.runId });
}

/**
 * Parses the CLI, prepares device, app and Metro once, runs each scenario in turn, prints one
 * JSON line per scenario, and returns the exit code of the worst final outcome. Never throws.
 */
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { "agent-device": { type: "string" }, all: { type: "boolean" } },
  });
  const names = values.all ? scenarioNames() : positionals;
  let metro: ChildProcess | null = null;
  let port = 0;
  const onSignal = () => {
    if (metro) stopMetro(metro);
    process.exit(exitCodes["could-not-run"]);
  };
  process.once("SIGINT", onSignal).once("SIGTERM", onSignal);

  let shared: Shared | { failed: string };
  try {
    if (names.length === 0 || (values.all && positionals.length > 0))
      throw new CouldNotRun(
        "Usage: pnpm scenario <name>... --agent-device <command>, or pnpm scenario --all --agent-device <command>.",
      );
    const command = values["agent-device"] ?? process.env.AGENT_DEVICE;
    if (!command)
      throw new CouldNotRun(
        "No agent-device command. Call device_open in T3 Code, then pass the command it returns with --agent-device <command> or AGENT_DEVICE=<command>.",
      );
    const device = agentDevice(command);
    const target = await boundDevice(device);

    progress(`installing the dev client on ${target.serial}`);
    const app = await installDevClient(target.serial);
    progress(`dev client: ${app.did}`);

    const metroLog = path.join(await mkdtemp(path.join(tmpdir(), "scenario-metro-")), "metro.log");
    port = Number(new URL(new URL(app.launchUrl).searchParams.get("url") ?? "").port);
    const found = await probeMetro(port);
    if (typeof found === "object")
      throw new CouldNotRun(
        `Port ${port} is held by something that is not Metro (${found.other}). Stop it, then rerun.`,
      );
    if (found === "metro") {
      progress(`reusing the Metro already on port ${port}`);
      await writeFile(
        metroLog,
        `This run reused a Metro that was already on port ${port}, so its output is not here.\n`,
      );
    } else {
      progress(`starting Metro on port ${port}`);
      metro = await startMetro(port, metroLog);
    }
    progress("warming the bundle");
    await warmBundle(port);
    shared = {
      command,
      device,
      deviceName: target.name,
      serial: target.serial,
      adb: findAdb(),
      app: { appId: app.appId, launchUrl: app.launchUrl },
      installLog: app.log,
      metroLog,
    };
  } catch (error) {
    shared = { failed: messageOf(error) };
  }

  let exitCode: number = exitCodes.passed;
  try {
    const queue = names.length > 0 ? names : [""];
    for (const [index, name] of queue.entries()) {
      const report = await runWithRetry(name, shared);
      exitCode = Math.max(exitCode, exitCodes[report.outcome]);
      console.log(
        JSON.stringify({
          outcome: report.outcome,
          scenario: report.scenario,
          ...(report.outcome === "passed"
            ? {}
            : report.outcome === "failed"
              ? { step: report.failure.name, error: report.failure.error }
              : { reason: report.reason }),
          ...(report.firstAttempt === null
            ? { attempts: 1 }
            : { attempts: 2, firstAttemptReason: report.firstAttempt.reason }),
          ...(report.acceptedDialogs.length === 0
            ? {}
            : { acceptedDialogs: report.acceptedDialogs }),
          page: path.join(repo, "artifacts/scenarios", report.runId, "index.html"),
          durationMs: report.durationMs,
        }),
      );
      if (report.outcome === "could-not-run" && report.stopsRun) {
        for (const later of queue.slice(index + 1))
          console.log(
            JSON.stringify({
              outcome: "could-not-run",
              scenario: later,
              reason: `Not run: ${report.scenario} stopped the run. ${report.reason}`,
              attempts: 0,
            }),
          );
        break;
      }
    }
  } finally {
    if (metro) {
      progress("stopping the Metro this run started");
      stopMetro(metro);
      await awaitMetroGone(metro, port);
    }
  }
  return exitCode;
}

process.exitCode = await main();
