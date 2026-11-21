import type { Scenario } from "../scripts/scenario.ts";

/** The stand-in radio is on with no adapter in range (`central=nothing`). Its search lasts 8 s. */
export default {
  description:
    "Car setup's Pair step searches ('Looking for your WayCAN…'), finds nothing, shows the 'No WayCAN found?' card and 'Search again', and 'Continue' stays disabled.",
  startsAt: "home-screen",
  steps: [
    {
      name: "Car setup opens at Pair with nothing in range",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&central=nothing&pick=none",
        );
        await app.waitFor("live-connect");
        await app.press("home-tab");
        await app.press("home-setup-car");
        await app.waitForText("car-setup-progress", "Step 1 of 5: Connect");
        await app.press("car-setup-next");
        await app.waitForText("car-setup-progress", "Step 2 of 5: Pair");
      },
    },
    {
      name: "The search finds nothing and says so",
      run: async (app) => {
        await app.press("car-setup-find");
        await app.waitForText("car-setup-find", "Looking for your WayCAN…");
        await app.waitForText(
          "car-setup-nothing-found-text",
          "No WayCAN found?. Check that it has power, Bluetooth is on, and no other app is connected. Confirm BLE and ELM327 mode in the WayCAN settings, then search again.",
          20_000,
        );
        await app.expectText("car-setup-find", "Search again");
        await app.expectAbsent("car-setup-device-0");
        await app.expectEnabled("car-setup-next", false);
      },
    },
  ],
} satisfies Scenario;
