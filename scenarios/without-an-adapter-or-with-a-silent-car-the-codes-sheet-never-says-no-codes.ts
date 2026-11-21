import type { Scenario } from "../scripts/scenario.ts";

/**
 * First with no adapter at all, then with the virtual car `codes=silent`, which answers the live
 * PIDs but sends NO DATA for 0101, 03, 07 and 0A. Neither may read as "No trouble codes".
 */
export default {
  description:
    "With no adapter, Home's codes sheet says 'Connect your adapter'. Connected to a car that does not answer the diagnostic requests, it says 'Your car didn't answer' with the time it checked, the button has no dot, Live shows no check engine card and keeps its live readouts. Neither ever says 'No trouble codes'.",
  startsAt: "home-screen",
  steps: [
    {
      name: "Without an adapter the sheet asks to connect one",
      run: async (app) => {
        await app.waitForText("home-codes", "Check engine codes");
        await app.press("home-codes");
        await app.waitForText(
          "codes-state",
          "Connect your adapter. Plug in your WayCAN and turn the ignition on, then try again.",
        );
        await app.expectText("codes-subtitle", "Fault codes from your car's computer");
        await app.expectAbsent("codes-row-0");
        await app.press("codes-close");
        await app.waitFor("home-screen");
      },
    },
    {
      name: "A car that does not answer connects and keeps its live readouts",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&start=30&limits=none&codes=silent",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.waitForText("live-readout-speed", "Speed 45 miles per hour");
        await app.idle(3_000);
        await app.expectAbsent("live-codes");
      },
    },
    {
      name: "The sheet says the car did not answer",
      run: async (app) => {
        await app.press("home-tab");
        await app.waitForText("home-codes", "Check engine codes");
        await app.expectAbsent("home-codes-badge");
        await app.press("home-codes");
        await app.waitForText(
          "codes-state",
          "Your car didn't answer. The adapter is connected, but the car's computer didn't return its codes. Try again with the engine running.",
        );
        await app.waitForText("codes-checked", /^Checked \d{1,2}:\d{2}.?[AP]M$/u);
        await app.expectText("codes-subtitle", "Fault codes from your car's computer");
      },
    },
  ],
} satisfies Scenario;
