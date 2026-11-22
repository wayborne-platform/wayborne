import { readDrive, startRouteDrive, turnOnFromLive } from "../scripts/background-drive.ts";
import type { Scenario } from "../scripts/scenario.ts";

/** How long the driver keeps declining every Location Accuracy prompt that shows. */
const watchMs = 45_000;
/** How long the app then stays in the background. */
const awayMs = 60_000;

/** The location service expo-location runs for the task. */
const service = "expo.modules.location.services.LocationTaskService";

let drive: Awaited<ReturnType<typeof startRouteDrive>> | null = null;

/**
 * With the device's Location Accuracy off, the trip's first location watch makes Google Play
 * services ask to turn it on. The driver declines. Measured before the fix: the prompt came back
 * on every return to the screen, 26 times in 45 s. The prompt belongs to the foreground watch, not
 * to background location, which runs whatever the answer (measured), so Live's badge stays on and
 * background deliveries keep recording.
 */
export default {
  description:
    "With Location Accuracy off and background recording on, a drive starts and Google Play services asks to turn on Location Accuracy. The driver answers 'No thanks' to every prompt for 45 s: it shows once. Live still reads 'Background logging on', the location service runs, and 60 s away records located background samples in the same trip.",
  startsAt: "home-screen",
  knownDialogs: "leave",
  steps: [
    {
      name: "Background recording is on with Location Accuracy off",
      run: async (app) => {
        await app.setPermission("grant", "all");
        await app.setLocationAccuracy(false);
        await app.returnToApp();
        await app.waitFor("home-screen");
        await turnOnFromLive(app);
      },
    },
    {
      name: "A drive starts and the driver declines every prompt for 45 s",
      run: async (app) => {
        drive = await startRouteDrive(app, { connected: false });
        const shown = await app.answerLocationAccuracyPrompts("No thanks", watchMs);
        console.error(`[scenario] the prompt showed ${shown} time(s) in ${watchMs / 1000} s`);
        if (shown !== 1)
          throw new Error(
            `The prompt should show once in ${watchMs / 1000} s, but showed ${shown} times.`,
          );
      },
    },
    {
      name: "Live says background logging is on and the service runs",
      run: async (app) => {
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.waitForText("live-background-badge", "Background logging on");
        const services = await app.foregroundServices();
        if (!services.some((entry) => entry.service === service))
          throw new Error(
            `The location service should run. Android lists ${JSON.stringify(services)}.`,
          );
      },
    },
    {
      name: "Away for 60 s the trip keeps recording located samples",
      run: async (app) => {
        await app.clearLog();
        const leftAt = Date.now();
        await app.goHome();
        await app.idle(awayMs);
        const deliveries = await app.logCount("Finished task 'flux-background-location'");
        const backAt = Date.now();
        await app.returnToApp();
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await drive?.stop();
        const { trips, samples } = readDrive(await app.pullDatabase("database"));
        // The 1 Hz poll runs until the home press lands and again from the return.
        const away = samples.filter(({ at }) => at > leftAt + 2_000 && at < backAt - 2_000);
        const facts = `${deliveries} deliveries, ${away.length} samples away, ${trips.length} trip(s)`;
        console.error(`[scenario] ${facts}`);
        if (trips.length !== 1 || away.length === 0 || !away.every(({ located }) => located))
          throw new Error(`Expected one trip with located samples while away: ${facts}.`);
      },
    },
  ],
} satisfies Scenario;
