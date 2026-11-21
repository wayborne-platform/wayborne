import {
  startRouteDrive,
  turnOnFromLive,
  waitForBackgroundService,
} from "../scripts/background-drive.ts";
import type { Scenario } from "../scripts/scenario.ts";

let drive: Awaited<ReturnType<typeof startRouteDrive>> | null = null;

/**
 * While a drive records in the background, Android shows the location service's notification
 * with the legacy title and text (backgroundLocationTaskService.ts foregroundService).
 */
export default {
  description:
    "With background recording on, a drive records and the app goes home. The notification shade shows 'Wayborne is monitoring your drive' and 'Recording vehicle data in the background'.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A drive records with background recording on",
      run: async (app) => {
        await app.setPermission("grant", "all");
        await turnOnFromLive(app);
        drive = await startRouteDrive(app);
        await waitForBackgroundService(app);
      },
    },
    {
      name: "In the background the shade shows the legacy title and text",
      run: async (app) => {
        await app.goHome();
        await app.openNotifications();
        await app.waitForLabel("Wayborne is monitoring your drive");
        await app.waitForLabel("Recording vehicle data in the background");
        const shown = await app.notifications();
        if (
          !shown.some(
            ({ title, text }) =>
              title === "Wayborne is monitoring your drive" &&
              text === "Recording vehicle data in the background",
          )
        )
          throw new Error(`The legacy notification should show. Shown: ${JSON.stringify(shown)}.`);
      },
    },
    {
      name: "Back in the app the drive is still connected",
      run: async (app) => {
        await app.back();
        await app.returnToApp();
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await drive?.stop();
      },
    },
  ],
} satisfies Scenario;
