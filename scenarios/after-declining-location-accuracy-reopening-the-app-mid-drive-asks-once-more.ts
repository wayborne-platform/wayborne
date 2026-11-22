import { startRouteDrive, turnOnFromLive } from "../scripts/background-drive.ts";
import type { Scenario } from "../scripts/scenario.ts";

/** The location service expo-location runs for the task. */
const service = "expo.modules.location.services.LocationTaskService";

let drive: Awaited<ReturnType<typeof startRouteDrive>> | null = null;

/**
 * The Location Accuracy prompt shows at most once per trip in each run of the app. After the
 * driver declines it, returning to the screen does not ask again, but reopening the app does:
 * the driver closes and reopens Wayborne mid-drive, the drive carries on, the prompt shows once
 * more, and this time the driver turns Location Accuracy on.
 */
export default {
  description:
    "With Location Accuracy off and background recording on, a drive starts and the driver declines the Location Accuracy prompt: it shows once in 20 s. The driver reopens the app mid-drive and the drive carries on: the prompt shows once more, the driver taps 'Turn on', it does not come back, Live reads 'Background logging on' and the location service runs.",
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
      name: "A drive starts and the driver declines the one prompt",
      run: async (app) => {
        drive = await startRouteDrive(app, { connected: false });
        const shown = await app.answerLocationAccuracyPrompts("No thanks", 20_000);
        if (shown !== 1)
          throw new Error(`The prompt should show once in 20 s, but showed ${shown}.`);
      },
    },
    {
      name: "Reopening the app mid-drive asks once more and the driver turns it on",
      run: async (app) => {
        await drive?.stop();
        await app.relaunch("home-screen");
        drive = await startRouteDrive(app, { connected: false });
        const shown = await app.answerLocationAccuracyPrompts("Turn on", 30_000);
        if (shown !== 1)
          throw new Error(`The prompt should show once in 30 s, but showed ${shown}.`);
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
        await drive?.stop();
      },
    },
  ],
} satisfies Scenario;
