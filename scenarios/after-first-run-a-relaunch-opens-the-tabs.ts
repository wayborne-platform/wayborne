import type { Scenario } from "../scripts/scenario.ts";

/**
 * A real first run to the end, with the stand-in adapter at 1x so it stays connected, then a
 * restart. A finished setup lands on the tabs.
 */
export default {
  description:
    "After accepting onboarding and finishing car setup, a restart opens straight on Home, with no onboarding and no car setup.",
  startsAt: "onboarding",
  firstRun: "shown",
  steps: [
    {
      name: "Onboarding and car setup to the end",
      run: async (app) => {
        await app.openLink("wayborne-redo-dev://dev/scenario?drive=synthetic-commute&pick=none");
        await app.waitFor("onboarding-accept");
        await app.press("onboarding-accept");
        await app.press("onboarding-continue");
        await app.waitForText("car-setup-progress", "Step 1 of 5: Connect");
        await app.press("car-setup-next");
        await app.press("car-setup-find");
        await app.waitForText("car-setup-find", "Search again", 20_000);
        await app.press("car-setup-device-0-pair");
        await app.waitForText("car-setup-device-0-pair", "Connected", 15_000);
        await app.press("car-setup-next");
        await app.press("car-setup-scan");
        await app.waitFor("car-setup-scan-result", 15_000);
        await app.press("car-setup-next");
        await app.waitForText("car-setup-progress", "Step 4 of 5: Permissions");
        await app.press("car-setup-next");
        await app.waitForText("car-setup-progress", "Step 5 of 5: Configure");
        await app.press("car-setup-next");
        await app.waitFor("home-screen");
      },
    },
    {
      name: "A restart opens Home",
      run: async (app) => {
        await app.relaunch("home-screen");
        await app.expectAbsent("onboarding");
        await app.expectAbsent("car-setup");
      },
    },
  ],
} satisfies Scenario;
