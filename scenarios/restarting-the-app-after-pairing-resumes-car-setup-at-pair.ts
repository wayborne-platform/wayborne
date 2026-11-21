import type { Scenario } from "../scripts/scenario.ts";

/**
 * The stand-in adapter plays at 1x so it stays connected. The setup is left open on Scan, then
 * the app restarts: by the legacy rule it resumes at Pair, never later, because a pairing and a
 * scan do not survive a restart.
 */
export default {
  description:
    "After pairing the Replay WayCAN and moving on to Scan, a restart reopens car setup at 'Step 2 of 5: Pair', not Scan.",
  startsAt: "onboarding",
  firstRun: "shown",
  steps: [
    {
      name: "Onboarding with the stand-in radio leads to car setup",
      run: async (app) => {
        await app.openLink("wayborne-redo-dev://dev/scenario?drive=synthetic-commute&pick=none");
        await app.waitFor("onboarding-accept");
        await app.press("onboarding-accept");
        await app.press("onboarding-continue");
        await app.waitForText("car-setup-progress", "Step 1 of 5: Connect");
      },
    },
    {
      name: "Pairing the adapter and moving on to Scan",
      run: async (app) => {
        await app.press("car-setup-next");
        await app.waitForText("car-setup-progress", "Step 2 of 5: Pair");
        await app.press("car-setup-find");
        await app.waitForText("car-setup-find", "Search again", 20_000);
        await app.press("car-setup-device-0-pair");
        await app.waitForText("car-setup-device-0-pair", "Connected", 15_000);
        await app.press("car-setup-next");
        await app.waitForText("car-setup-progress", "Step 3 of 5: Scan");
      },
    },
    {
      name: "A restart resumes at Pair",
      run: async (app) => {
        await app.relaunch("car-setup");
        await app.waitForText("car-setup-progress", "Step 2 of 5: Pair");
        await app.expectText("car-setup-title", "Pair over Bluetooth");
        await app.expectAbsent("onboarding");
        await app.expectAbsent("home-screen");
      },
    },
  ],
} satisfies Scenario;
