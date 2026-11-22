import type { Scenario } from "../scripts/scenario.ts";

/** An app past first run with no adapter connected. Each way in opens a rerun at Connect. */
export default {
  description:
    "On a set-up app, Home's 'Set up car' header button opens car setup at 'Step 1 of 5: Connect', back returns to Home, and it opens at step 1 again after being left on Pair. The check engine sheet's 'Connect your adapter' state has 'Set up adapter', which closes the sheet and opens car setup at step 1.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The header button opens car setup at step 1",
      run: async (app) => {
        await app.expectText("home-setup-car", "Set up car");
        await app.press("home-setup-car");
        await app.waitForText("car-setup-progress", "Step 1 of 5: Connect");
        await app.press("car-setup-next");
        await app.waitForText("car-setup-progress", "Step 2 of 5: Pair");
      },
    },
    {
      name: "Back returns to Home and the button starts at step 1 again",
      run: async (app) => {
        await app.back();
        await app.waitFor("home-screen");
        await app.expectAbsent("car-setup");
        await app.press("home-setup-car");
        await app.waitForText("car-setup-progress", "Step 1 of 5: Connect");
        await app.back();
        await app.waitFor("home-screen");
      },
    },
    {
      name: "The codes sheet's Set up adapter opens car setup",
      run: async (app) => {
        await app.press("home-codes");
        await app.waitForText(
          "codes-state",
          "Connect your adapter. Plug in your WayCAN and turn the ignition on, then try again.",
        );
        await app.expectText("codes-setup-adapter", "Set up adapter");
        await app.press("codes-setup-adapter");
        await app.waitForText("car-setup-progress", "Step 1 of 5: Connect");
        await app.expectAbsent("codes");
      },
    },
  ],
} satisfies Scenario;
