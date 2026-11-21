import type { Scenario } from "../scripts/scenario.ts";

/**
 * Background recording from Live's header button, on a fresh install with no permission asked
 * yet. It confirms first, then asks in the legacy order: location while in use (a system dialog),
 * then background location, which Android 11 and later can only grant on the app's location page
 * in phone Settings ("Allow all the time"), then notifications for the location service's
 * notification. The first time the driver comes back from that page without choosing "Allow all
 * the time": the setting stays off and the legacy alert says why. The second time they allow it.
 */
export default {
  description:
    "On Live, the background button asks to confirm, then asks for location while using the app and sends the driver to the location page in phone Settings. Leaving it at 'Allow only while using the app' keeps background recording off with the legacy explanation. Choosing 'Allow all the time' and allowing notifications turns it on, shows 'Background logging on' under the title, and Settings' Background Monitoring card agrees.",
  startsAt: "home-screen",
  steps: [
    {
      name: "Live's background button is off and asks to confirm",
      run: async (app) => {
        await app.press("live-tab");
        await app.waitForText("live-background", "Turn on background logging");
        await app.expectAbsent("live-background-badge");
        await app.press("live-background");
        await app.expectDialog("Enable Background Monitoring");
        await app.expectDialog(
          "Wayborne can keep trip logging active when you switch apps if background permissions are allowed. Keep the paired WayCAN in range. This may affect battery life.",
        );
      },
    },
    {
      name: "Enable asks for location while in use, then opens the location page in Settings",
      run: async (app) => {
        await app.answerDialog("ENABLE");
        await app.answerDialog("While using the app");
        await app.pressText("Allow only while using the app", 15_000);
      },
    },
    {
      name: "Coming back without 'Allow all the time' leaves it off and says why",
      run: async (app) => {
        await app.back();
        await app.expectDialog("Background Monitoring Failed");
        await app.expectDialog(
          'Set location access to "Always" in Settings to keep logging trips while Wayborne is closed.',
        );
        await app.answerDialog("OK");
        await app.waitForText("live-background", "Turn on background logging");
        await app.expectAbsent("live-background-badge");
      },
    },
    {
      name: "Choosing 'Allow all the time' and allowing notifications turns it on",
      run: async (app) => {
        await app.press("live-background");
        await app.answerDialog("ENABLE");
        await app.pressText("Allow all the time", 15_000);
        await app.back();
        await app.answerDialog("Allow");
        await app.expectDialog("Background Monitoring Enabled");
        await app.expectDialog(
          "Wayborne will collect BLE vehicle data when available and use GPS when the adapter cannot respond.",
        );
        await app.answerDialog("OK");
        await app.waitForText("live-background-badge", "Background logging on");
        await app.expectText("live-background", "Turn off background logging");
      },
    },
    {
      name: "Settings' Background Monitoring card shows it on, with no trip to run it for",
      run: async (app) => {
        await app.press("home-tab");
        await app.press("home-settings");
        await app.waitFor("settings-menu");
        await app.scrollTo("settings-background-warning");
        await app.expectText(
          "settings-background-description",
          "Background tasks are enabled. Keep the paired WayCAN nearby for vehicle data; GPS can continue trip logging when it is unavailable.",
        );
        await app.expectText("settings-background-last-update", "Last Update: Never");
        await app.expectText(
          "settings-background-location-updates",
          "Location Updates: Not registered",
        );
      },
    },
  ],
} satisfies Scenario;
