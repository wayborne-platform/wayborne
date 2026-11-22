import type { Scenario } from "../scripts/scenario.ts";

/**
 * Car setup from Home with the stand-in adapter picked (it plays at 40x, so its drive is over
 * before Configure and no trip keeps background location running) and the phone's own location,
 * so every permission is a real system one. "In background" goes through background recording's
 * own flow: location while in use, then the location page in phone Settings, then notifications.
 */
export default {
  description:
    "In car setup, 'Allow location' asks the system. In Configure, 'In background' asks for location and sends the driver to phone Settings; coming back without 'Allow all the time' shows the legacy reason, and allowing it plus notifications turns background recording on. '10 mph' sets the tolerance, and Settings shows 10 and Background Monitoring on.",
  startsAt: "home-screen",
  steps: [
    {
      name: "Car setup reaches Scan with the adapter connected",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=40&location=device",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.press("home-tab");
        await app.press("home-setup-car");
        await app.press("car-setup-next");
        await app.waitForText("car-setup-progress", "Step 2 of 5: Pair");
        await app.press("car-setup-next");
        await app.waitForText("car-setup-progress", "Step 3 of 5: Scan");
        await app.press("car-setup-scan");
        await app.waitFor("car-setup-scan-result", 15_000);
      },
    },
    {
      name: "Allow location asks the system",
      run: async (app) => {
        await app.press("car-setup-next");
        await app.waitForText("car-setup-progress", "Step 4 of 5: Permissions");
        await app.expectText("car-setup-location-allow", "Allow location");
        await app.press("car-setup-location-allow");
        await app.answerDialog("While using the app");
        await app.waitForText("car-setup-location-allow", "Allowed");
      },
    },
    {
      name: "In background without Allow all the time shows the reason",
      run: async (app) => {
        await app.press("car-setup-next");
        await app.waitForText("car-setup-progress", "Step 5 of 5: Configure");
        await app.press("car-setup-recording-background");
        await app.pressText("Allow only while using the app", 15_000);
        await app.back();
        await app.waitForText(
          "car-setup-error",
          'Set location access to "Always" in Settings to keep logging trips while Wayborne is closed.',
        );
      },
    },
    {
      name: "In background with Allow all the time and notifications turns it on",
      run: async (app) => {
        await app.press("car-setup-recording-background");
        await app.pressText("Allow all the time", 15_000);
        await app.back();
        await app.answerDialog("Allow");
        await app.waitFor("car-setup-next");
        await app.expectAbsent("car-setup-error");
      },
    },
    {
      name: "10 mph sets the tolerance and Finish setup returns to Home",
      run: async (app) => {
        await app.press("car-setup-tolerance-10");
        await app.waitForText("car-setup-tolerance-current", "Current tolerance: 10 mph");
        await app.press("car-setup-next");
        await app.waitFor("home-screen");
      },
    },
    {
      name: "Settings shows 10 mph and Background Monitoring on",
      run: async (app) => {
        await app.press("home-settings");
        await app.waitFor("settings-menu");
        await app.expectText("settings-threshold", "10");
        await app.scrollTo("settings-background-warning");
        await app.expectText(
          "settings-background-description",
          "Background tasks are enabled. Keep the paired WayCAN nearby for vehicle data; GPS can continue trip logging when it is unavailable.",
        );
      },
    },
  ],
} satisfies Scenario;
