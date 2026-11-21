import {
  readDrive,
  startRouteDrive,
  turnOnFromLive,
  waitForBackgroundService,
} from "../scripts/background-drive.ts";
import type { Scenario } from "../scripts/scenario.ts";

/** How long the app stays in the background. */
const awayMs = 120_000;
/**
 * The legacy update interval on Android (backgroundLocationTaskService.ts timeInterval). While
 * the car moves at least 50 m per interval, which it does the whole stretch (40 km/h or more),
 * Android delivers once per interval, so 120 s away holds 4 deliveries, one more or less by where
 * the interval falls against the moments the app left and came back. The stretch runs from just
 * before the app leaves to just before it returns, so every delivery in it found the app away. Each delivery reads the car
 * once and records one sample.
 */
const intervalMs = 30_000;

let drive: Awaited<ReturnType<typeof startRouteDrive>> | null = null;
let leftAt = 0;
let backAt = 0;
let deliveries = 0;

/**
 * The samples a backgrounded stretch from `leftAt` to `backAt` (host times) recorded. The 1 Hz
 * poll keeps sampling until the home press lands, and again from the moment the app is back, and
 * the emulator's clock, which stamps samples, drifts up to about a second from the host's, so a
 * run of samples under 1.5 s apart that reaches past either end belongs to the foreground.
 */
function awaySamples(samples: readonly { at: number; located: boolean }[]) {
  const foreground = new Set<number>();
  for (const [index, sample] of samples.entries()) {
    const previous = samples[index - 1];
    if (
      sample.at <= leftAt ||
      (previous && foreground.has(index - 1) && sample.at - previous.at < 1_500)
    )
      foreground.add(index);
  }
  for (let index = samples.length - 1; index >= 0; index -= 1) {
    const sample = samples[index];
    const next = samples[index + 1];
    if (
      sample &&
      (sample.at >= backAt || (next && foreground.has(index + 1) && next.at - sample.at < 1_500))
    )
      foreground.add(index);
  }
  return samples.filter((_, index) => !foreground.has(index));
}

/**
 * The commute at real speed with background recording on and every permission granted. The
 * driver leaves the app at drive second 40 for 120 s. Background location keeps delivering the
 * phone's position and each delivery measured while away records one sample with it, so the trip
 * has samples for the stretch at the delivery rate, and the drive stays one trip. Deliveries are
 * counted from the device log, where expo-task-manager notes each one it finishes ("Finished
 * task"). Measured: the first wake after leaving brings, beside the current fix, one Android held
 * back from 30 s before, which records nothing, so samples are at most the deliveries.
 */
export default {
  description:
    "With background recording on, the commute replays at real speed while the emulator's GPS follows its route. The app goes home at drive second 40 for 120 s. The pulled database shows one trip with one located sample per background location delivery in that stretch (4, one more or less), about 30 s apart, then 1 Hz again on return.",
  startsAt: "home-screen",
  steps: [
    {
      name: "Background recording is on and a drive starts",
      run: async (app) => {
        await app.setPermission("grant", "all");
        await turnOnFromLive(app);
        drive = await startRouteDrive(app);
        await waitForBackgroundService(app);
      },
    },
    {
      name: "The driver leaves the app at drive second 40 for 120 s",
      run: async (app) => {
        if (!drive) throw new Error("The drive did not start.");
        await app.idle(Math.max(0, drive.from + 40_000 - Date.now()));
        await app.clearLog();
        leftAt = Date.now();
        await app.goHome();
        await app.idle(Math.max(0, leftAt + awayMs - Date.now()));
        deliveries = await app.logCount("Finished task 'flux-background-location'");
        backAt = Date.now();
        await app.returnToApp();
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await drive.stop();
      },
    },
    {
      name: "The backgrounded stretch has one located sample per delivery, in the same trip",
      run: async (app) => {
        await app.idle(3_000);
        const { trips, samples } = readDrive(await app.pullDatabase("database"));
        const away = awaySamples(samples);
        const gaps = away.slice(1).map((sample, index) => sample.at - (away[index]?.at ?? 0));
        const facts = `${away.length} samples in ${(backAt - leftAt) / 1000} s away, ${deliveries} deliveries, gaps ${gaps.map((gap) => Math.round(gap / 1000)).join(", ")} s, ${trips.length} trip(s)`;
        const expected = Math.round((backAt - leftAt) / intervalMs);
        if (trips.length !== 1) throw new Error(`Expected one trip: ${facts}.`);
        if (Math.abs(away.length - expected) > 1 || away.length > deliveries)
          throw new Error(
            `Expected ${expected} samples give or take 1, none beyond the deliveries: ${facts}.`,
          );
        if (!away.every(({ located }) => located))
          throw new Error(`Every background sample should carry the delivered fix: ${facts}.`);
        if (!gaps.every((gap) => Math.abs(gap - intervalMs) < 3_000))
          throw new Error(`Background samples should be about 30 s apart: ${facts}.`);
        if (!samples.some(({ at }) => at > backAt))
          throw new Error(`The foreground poll should record again on return: ${facts}.`);
        console.error(`[scenario] ${facts}`);
      },
    },
  ],
} satisfies Scenario;
