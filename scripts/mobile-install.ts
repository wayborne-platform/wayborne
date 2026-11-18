// oxlint's type-aware pass ignores tsconfig `types`, so Node's types are referenced here.
/// <reference types="node" />
/**
 * Puts the Android development client for this checkout on one emulator. Physical phones are refused.
 *
 *   pnpm mobile:install android [serial]           ensure: skip, install from cache, or build then install
 *   pnpm mobile:install android [serial] --check   report only; exit 0 up to date, 2 needs install, 3 needs build, 1 failed
 *
 * Prints one JSON line on stdout. Everything else, including Gradle output, goes to the log file named in it.
 * APKs are cached by native fingerprint under ~/.cache/wayborne/native-clients/android.
 */
import { spawn } from "node:child_process";
import { closeSync, existsSync, openSync, readdirSync, readFileSync, writeSync } from "node:fs";
import { copyFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { createFingerprintAsync } from "expo/fingerprint";

/** Must match the --port in the `dev:client` script in package.json. */
const metroPort = 8091;
const jdkMajors = [17, 21];
const abis = ["x86_64", "arm64-v8a"] as const;
type Abi = (typeof abis)[number];

const repo = path.resolve(import.meta.dirname, "..");
const cache = path.join(homedir(), ".cache/wayborne/native-clients/android");
const startedAt = Date.now();
const logPath = path.join(
  cache,
  "logs",
  `${new Date(startedAt).toISOString().replaceAll(":", "-")}.log`,
);

process.env.APP_VARIANT = "development";
const { default: appConfig } = await import("../app.config.ts");
const appId = appConfig.android.package;

/** What the device needs. Only `--check` reports this. */
type Status = "up-to-date" | "needs-install" | "needs-build";
type Target = { fingerprint: string; device: string; package: string; abi: Abi; apk: string };
/** The JSON line on stdout. `jdk` exists only when this run built the APK. */
type Result =
  | (Target & { state: Status })
  | (Target & { state: "ready"; did: "nothing" | "installed-from-cache"; launchUrl: string })
  | (Target & { state: "ready"; did: "built-and-installed"; jdk: string; launchUrl: string })
  | { state: "failed"; reason: string };

const exitCodes = {
  "up-to-date": 0,
  ready: 0,
  failed: 1,
  "needs-install": 2,
  "needs-build": 3,
} as const satisfies Record<Result["state"], number>;

/** The per-device record of what this script installed, verified against the device before it is trusted. */
type InstallRecord = { fingerprint: string; installedHash: string };

let logFd: number | undefined;
/** Appends to the run's log file, creating it on first use. */
function log(text: string | Buffer) {
  logFd ??= openSync(logPath, "a");
  if (typeof text === "string") writeSync(logFd, text);
  else writeSync(logFd, text);
}

/** Runs a program with output going to the log. Resolves with stdout; rejects with the output tail on a non-zero exit. */
function run(
  program: string,
  args: readonly string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<string> {
  log(`\n$ ${program} ${args.join(" ")}\n`);
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, {
      cwd: options.cwd ?? repo,
      env: options.env ?? process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let tail = "";
    const collect = (chunk: Buffer, isStdout: boolean) => {
      log(chunk);
      if (isStdout) stdout += chunk.toString();
      tail = (tail + chunk.toString()).slice(-3000);
    };
    child.stdout.on("data", (chunk: Buffer) => collect(chunk, true));
    child.stderr.on("data", (chunk: Buffer) => collect(chunk, false));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) return resolve(stdout);
      const lines = tail.trimEnd().split("\n").slice(-12).join("\n");
      reject(new Error(`${path.basename(program)} ${args.join(" ")} exited ${code}:\n${lines}`));
    });
  });
}

/** Finds the Android SDK: ANDROID_HOME, ANDROID_SDK_ROOT, then ~/Android/Sdk. It must hold platform-tools/adb. */
function resolveSdk() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(homedir(), "Android/Sdk"),
  ];
  const sdk = candidates.find((dir) => dir && existsSync(path.join(dir, "platform-tools/adb")));
  if (sdk) return sdk;
  throw new Error(
    "No Android SDK with platform-tools found in ANDROID_HOME, ANDROID_SDK_ROOT or ~/Android/Sdk. Install the Android SDK command-line tools into ~/Android/Sdk, run `~/Android/Sdk/cmdline-tools/latest/bin/sdkmanager platform-tools`, then rerun.",
  );
}

/** Picks a JDK Gradle can use: JAVA_HOME, then ~/.jdks/*, then /usr/lib/jvm/*. Reads each JDK's `release` file. */
function resolveJdk() {
  const children = (dir: string) =>
    existsSync(dir) ? readdirSync(dir).map((name) => path.join(dir, name)) : [];
  const candidates = [
    process.env.JAVA_HOME,
    ...children(path.join(homedir(), ".jdks")),
    ...children("/usr/lib/jvm"),
  ];
  for (const home of candidates) {
    if (
      !home ||
      !existsSync(path.join(home, "bin/javac")) ||
      !existsSync(path.join(home, "release"))
    )
      continue;
    const version = /^JAVA_VERSION="([^"]+)"/m.exec(
      readFileSync(path.join(home, "release"), "utf8"),
    )?.[1];
    if (version && jdkMajors.includes(Number.parseInt(version, 10))) return { home, version };
  }
  throw new Error(
    `No JDK ${jdkMajors.join(" or ")} found in JAVA_HOME, ~/.jdks or /usr/lib/jvm. Install one with \`sudo apt install openjdk-21-jdk-headless\`, or unpack a Temurin JDK under ~/.jdks, then rerun.`,
  );
}

/** Parses `adb devices` output into serials and their states. */
function parseDevices(output: string) {
  return output
    .split("\n")
    .slice(1)
    .flatMap((line) => {
      const [serial, state] = line.trim().split(/\s+/);
      return serial && state ? [{ serial, state }] : [];
    });
}

/** Returns the requested serial if it is ready, or the only ready device when none is requested. */
async function pickDevice(adb: string, requested: string | undefined) {
  const devices = parseDevices(await run(adb, ["devices"]));
  const ready = devices
    .filter((device) => device.state === "device")
    .map((device) => device.serial);
  if (requested !== undefined) {
    const found = devices.find((device) => device.serial === requested);
    if (found?.state === "device") return requested;
    throw new Error(
      found
        ? `Device ${requested} is ${found.state}, not ready. Wait for it to boot or unlock it, then rerun.`
        : `Device ${requested} is not connected. Ready devices: ${ready.join(", ") || "none"}.`,
    );
  }
  const [only, ...others] = ready;
  if (only !== undefined && others.length === 0) return only;
  throw new Error(
    only === undefined
      ? "No Android device is connected. Open the emulator (device_open in T3 Code), then rerun."
      : `Several Android devices are connected (${ready.join(", ")}). Rerun with one: pnpm mobile:install android <serial>.`,
  );
}

/** Reads the device's primary ABI. One APK per ABI serves every device with that ABI. */
async function deviceAbi(adb: (...args: string[]) => Promise<string>): Promise<Abi> {
  const value = (await adb("shell", "getprop", "ro.product.cpu.abi")).trim();
  const abi = abis.find((candidate) => candidate === value);
  if (abi) return abi;
  throw new Error(`Unsupported device ABI "${value}". Use an x86_64 or arm64-v8a emulator.`);
}

/** Throws unless the device is an Android emulator. Android 12+ images set ro.boot.qemu, older ones ro.kernel.qemu. */
async function requireEmulator(adb: (...args: string[]) => Promise<string>, device: string) {
  const qemu = await adb("shell", "getprop ro.boot.qemu; getprop ro.kernel.qemu");
  if (qemu.split("\n").some((line) => line.trim() === "1")) return;
  throw new Error(
    `${device} is not an emulator. Only Android emulators are supported for now: the dev client reaches Metro at 10.0.2.2, the emulator's alias for the host, and a physical phone has no route to Metro yet.`,
  );
}

/** SHA-256 of the APKs the device holds for the app (comma-joined if split), or null when it is not installed. */
async function installedHash(adb: (...args: string[]) => Promise<string>) {
  // `pm path` exits 1 when the package is not installed.
  const listing = await adb("shell", `pm path ${appId} || true`);
  const apks = listing
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("package:"))
    .map((line) => line.slice("package:".length))
    .sort();
  if (apks.length === 0) return null;
  const hashes = await Promise.all(
    apks.map(async (apk) => {
      if (!/^\/[\w/+=.~-]+\.apk$/.test(apk))
        throw new Error(`Unexpected APK path on device: ${apk}`);
      const hash = /^[a-f0-9]{64}\b/.exec(await adb("shell", "sha256sum", apk))?.[0];
      if (!hash) throw new Error(`Could not hash ${apk} on the device.`);
      return hash;
    }),
  );
  return hashes.join(",");
}

/** Parses a saved install record. Anything malformed counts as no record. */
function parseRecord(text: string): InstallRecord | null {
  const value: unknown = JSON.parse(text);
  if (
    typeof value === "object" &&
    value !== null &&
    "fingerprint" in value &&
    "installedHash" in value &&
    typeof value.fingerprint === "string" &&
    typeof value.installedHash === "string"
  )
    return { fingerprint: value.fingerprint, installedHash: value.installedHash };
  return null;
}

/** Native fingerprint of the development variant for Android. Generated native folders stay out of the hash. */
async function fingerprint() {
  const { hash } = await createFingerprintAsync(repo, {
    platforms: ["android"],
    ignorePaths: ["android/**", "ios/**"],
    silent: true,
  });
  return hash;
}

/** Prebuilds and assembles a debug APK for one ABI, then moves it into the cache at `apk`. Returns the JDK used. */
async function build(abi: Abi, expected: string, apk: string, sdk: string) {
  const jdk = resolveJdk();
  const env = {
    ...process.env,
    ANDROID_HOME: sdk,
    JAVA_HOME: jdk.home,
    CI: "1",
    EXPO_NO_GIT_STATUS: "1",
  };
  log(`\nBuilding with JDK ${jdk.version} at ${jdk.home}\n`);
  await run(
    path.join(repo, "node_modules/.bin/expo"),
    ["prebuild", "--clean", "--platform", "android", "--no-install"],
    { env },
  );
  const android = path.join(repo, "android");
  await run(
    "./gradlew",
    ["app:assembleDebug", `-PreactNativeArchitectures=${abi}`, "--no-daemon"],
    { cwd: android, env },
  );
  if ((await fingerprint()) !== expected)
    throw new Error("Native inputs changed during the build, so the APK was discarded. Rerun.");
  await mkdir(path.dirname(apk), { recursive: true });
  const staging = `${apk}.${process.pid}.tmp`;
  await copyFile(path.join(android, "app/build/outputs/apk/debug/app-debug.apk"), staging);
  await rename(staging, apk);
  return `${jdk.version} (${jdk.home})`;
}

/** The link that opens the installed dev client on this checkout's Metro, skipping the launcher UI and onboarding. */
function launchUrl() {
  // Not `adb reverse`: under WSL mirrored networking a closed loopback port hangs instead of refusing,
  // and a reverse forward makes the adb server do that connect, which stalls every adb client.
  const metro = encodeURIComponent(`http://10.0.2.2:${metroPort}`);
  return `${appConfig.scheme}://expo-development-client/?url=${metro}&disableOnboarding=1&disableFab=1&disableAutoLaunch=1`;
}

/** Parses the CLI, decides what the device needs, and in ensure mode makes it so. */
async function main(): Promise<Result> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { check: { type: "boolean", default: false } },
  });
  const [platform, requested, ...extra] = positionals;
  if (platform !== "android" || extra.length > 0)
    throw new Error(
      "Usage: pnpm mobile:install android [serial] [--check]. Only android is supported.",
    );

  const sdk = resolveSdk();
  const adbPath = path.join(sdk, "platform-tools/adb");
  const device = await pickDevice(adbPath, requested);
  const adb = (...args: string[]) => run(adbPath, ["-s", device, ...args]);
  await requireEmulator(adb, device);
  const [abi, hash, installed] = await Promise.all([
    deviceAbi(adb),
    fingerprint(),
    installedHash(adb),
  ]);
  const apk = path.join(cache, `development-${abi}`, hash, "app-debug.apk");
  const recordPath = path.join(cache, "devices", `${device.replaceAll(/[^\w.-]/g, "_")}.json`);
  const record = await readFile(recordPath, "utf8")
    .then(parseRecord)
    .catch(() => null);
  const target = { fingerprint: hash, device, package: appId, abi, apk } satisfies Target;

  const upToDate =
    installed !== null && record?.installedHash === installed && record.fingerprint === hash;
  const status: Status = upToDate
    ? "up-to-date"
    : existsSync(apk)
      ? "needs-install"
      : "needs-build";
  if (values.check) return { ...target, state: status };

  if (status === "up-to-date")
    return { ...target, state: "ready", did: "nothing", launchUrl: launchUrl() };
  const jdk = status === "needs-build" ? await build(abi, hash, apk, sdk) : null;
  await adb("install", "-r", "-d", apk).catch((error: unknown) => {
    if (String(error).includes("INSTALL_FAILED_UPDATE_INCOMPATIBLE"))
      throw new Error(
        `The installed app has a different signature. Run \`adb -s ${device} uninstall ${appId}\`, then rerun.`,
      );
    throw error;
  });
  const after = await installedHash(adb);
  if (after === null) throw new Error(`adb install finished but ${appId} is not on ${device}.`);
  await mkdir(path.dirname(recordPath), { recursive: true });
  await writeFile(
    recordPath,
    JSON.stringify({ fingerprint: hash, installedHash: after } satisfies InstallRecord),
  );
  return jdk === null
    ? { ...target, state: "ready", did: "installed-from-cache", launchUrl: launchUrl() }
    : { ...target, state: "ready", did: "built-and-installed", jdk, launchUrl: launchUrl() };
}

await mkdir(path.dirname(logPath), { recursive: true });
const result = await main().catch((error: unknown): Result => ({
  state: "failed",
  reason: error instanceof Error ? error.message : String(error),
}));
if (logFd !== undefined) closeSync(logFd);
const { state, ...details } = result;
console.log(
  JSON.stringify({
    state,
    ...details,
    log: logPath,
    durationMs: Date.now() - startedAt,
  }),
);
process.exitCode = exitCodes[result.state];
