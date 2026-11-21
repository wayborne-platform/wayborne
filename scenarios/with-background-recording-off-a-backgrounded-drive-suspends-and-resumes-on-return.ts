import { readDrive, startRouteDrive } from "../scripts/background-drive.ts";
import type { Scenario } from "../scripts/scenario.ts";

/** How long the app stays in the background: inside the 3 minute adapter grace period. */
const awayMs = 60_000;

let drive: Awaited<ReturnType<typeof startRouteDrive>> | null = null;
let leftAt = 0;
let backAt = 0;
let tripId = "";

/**
 * The commute at real speed with background recording off (the default) and every permission
 * granted. Measured on the emulator: with the app in the background and no location service, JS
 * timers stop, so nothing polls the car. Leaving the app is the adapter going away for the trip:
 * it suspends at its last reading. Back 60 s later, inside the 3 minute grace period, the first
 * reading resumes the same trip by the existing rule, with nothing recorded in between.
 */
export default {
  description:
    "With background recording off, the commute replays at real speed and the app goes home at drive second 40 for 60 s. While it is away the trip is suspended at its last reading and records nothing. On return the next reading resumes the same trip, inside the 3 minute grace period, with no samples from the stretch away.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A drive starts with background recording off",
      run: async (app) => {
        await app.setPermission("grant", "all");
        await app.press("live-tab");
        await app.waitForText("live-background", "Turn on background logging");
        drive = await startRouteDrive(app);
      },
    },
    {
      name: "Away from the app, the trip is suspended at its last reading",
      run: async (app) => {
        if (!drive) throw new Error("The drive did not start.");
        await app.idle(Math.max(0, drive.from + 40_000 - Date.now()));
        leftAt = Date.now();
        await app.goHome();
        await app.idle(5_000);
        const { trips, samples } = readDrive(await app.pullDatabase("database-away"));
        const [trip, ...others] = trips;
        if (!trip || others.length > 0)
          throw new Error(`Expected one trip, found ${trips.length}.`);
        if (trip.suspendedAt === null || trip.suspendedAt !== trip.lastSampleAt)
          throw new Error("The trip should be suspended at its last reading.");
        // The app polls until the home press lands, a second or two after it was sent, and the
        // emulator's clock, which stamps the reading, drifts up to about a second from the host's.
        if (trip.lastSampleAt < leftAt - 2_000 || trip.lastSampleAt > leftAt + 5_000)
          throw new Error("The trip should be suspended at the reading before it left.");
        if (samples.some(({ at }) => at > trip.lastSampleAt))
          throw new Error("Nothing should be recorded while the app is away.");
        tripId = trip.id;
        leftAt = trip.lastSampleAt;
      },
    },
    {
      name: "Back within the grace period, the same trip resumes",
      run: async (app) => {
        if (!drive) throw new Error("The drive did not start.");
        await app.idle(Math.max(0, leftAt + awayMs - Date.now()));
        backAt = Date.now();
        await app.returnToApp();
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.idle(3_000);
        await drive.stop();
        const { trips, samples } = readDrive(await app.pullDatabase("database-back"));
        const [trip, ...others] = trips;
        if (!trip || others.length > 0)
          throw new Error(`Expected one trip, found ${trips.length}.`);
        if (trip.id !== tripId || trip.suspendedAt !== null || trip.endedAt !== null)
          throw new Error("The same trip should be recording again.");
        // The emulator's clock stamps the first reading back and drifts up to about a second
        // behind the host's, so that reading may read just before `backAt`.
        if (samples.some(({ at }) => at > leftAt && at < backAt - 1_500))
          throw new Error("The stretch away should have no samples.");
        const resumed = samples.find(({ at }) => at >= backAt);
        if (!resumed) throw new Error("The trip should record again on return.");
        console.error(
          `[scenario] one trip ${trip.id.slice(0, 8)}, ${Math.round((trip.lastSampleAt - trip.startedAt) / 1000)} s long so far, no samples for ${Math.round((resumed.at - leftAt) / 1000)} s, resumed ${Math.round((resumed.at - backAt) / 100) / 10} s after return`,
        );
      },
    },
  ],
} satisfies Scenario;
