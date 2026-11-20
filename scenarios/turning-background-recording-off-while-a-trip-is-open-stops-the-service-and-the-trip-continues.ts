import { startRouteDrive, turnOnFromLive } from "../scripts/background-drive.ts";
import type { Driver, Scenario } from "../scripts/scenario.ts";

/** The location service expo-location runs, and the notification channel it posts under for the task. */
const service = "expo.modules.location.services.LocationTaskService";
const channel = "com.wayborne.mobile.redo.dev:flux-background-location";

/** The legacy notification title (backgroundLocationTaskService.ts foregroundService). */
const title = "Wayborne is monitoring your drive";

/**
 * Waits up to 20 s for the location service to run in the foreground with its notification
 * showing, or for neither. Android posts the notification a moment after the service starts.
 */
async function waitForService(app: Driver, running: boolean) {
  const deadline = Date.now() + 20_000;
  for (;;) {
    const services = await app.foregroundServices();
    const shown = await app.notifications();
    const serviceRuns = services.some(
      (entry) => entry.service === service && entry.channel === channel,
    );
    const notified = shown.some((entry) => entry.title === title);
    if (serviceRuns === running && notified === running && (running || shown.length === 0)) return;
    if (Date.now() > deadline)
      throw new Error(
        `The location service and its notification should ${running ? "" : "not "}show. Android lists services ${JSON.stringify(services)} and notifications ${JSON.stringify(shown)}.`,
      );
    await app.idle(500);
  }
}

let drive: Awaited<ReturnType<typeof startRouteDrive>> | null = null;

/**
 * With background recording on, an open trip runs the location foreground service with its
 * notification. Turning background recording off on Live stops the service at once, so the
 * notification goes, and the trip keeps recording in the foreground.
 */
export default {
  description:
    "With background recording on and a drive recording, Android runs the location service in the foreground with its notification. Turning background recording off on Live says 'Background Monitoring Disabled', the service and its notification go, and the drive keeps recording.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A drive with background recording on runs the location service",
      run: async (app) => {
        await app.setPermission("grant", "all");
        await turnOnFromLive(app);
        drive = await startRouteDrive(app);
        await waitForService(app, true);
      },
    },
    {
      name: "Turning it off on Live stops the service and its notification",
      run: async (app) => {
        await app.press("live-background");
        await app.expectDialog("Background Monitoring Disabled");
        await app.expectDialog("Wayborne will only collect trip data while the app is open.");
        await app.answerDialog("OK");
        await app.expectAbsent("live-background-badge");
        await waitForService(app, false);
      },
    },
    {
      name: "The trip keeps recording in the foreground",
      run: async (app) => {
        const before = await app.readText("live-connection");
        await app.idle(3_000);
        const after = await app.readText("live-connection");
        if (after === before || !after.startsWith("Connected."))
          throw new Error(
            `Live should keep receiving readings. Before: ${before}. After: ${after}.`,
          );
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", "Current Trip");
        await drive?.stop();
      },
    },
  ],
} satisfies Scenario;
