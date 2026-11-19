import type { Scenario } from "../scripts/scenario.ts";

/**
 * The virtual car with `codes=none` answers 0101 with the lamp off and Modes 03, 07 and 0A with a
 * count of zero. Each new session checks once by itself, and opening the sheet checks again.
 */
export default {
  description:
    "With a car that holds no trouble codes and has the lamp off, Home's check engine button has no dot and reads 'Check engine codes'; its sheet says 'No trouble codes' and that the check-engine light is off, with the time it checked. Live shows no check engine card.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The replay connects and Live shows no check engine card",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&start=30&limits=none&codes=none",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.idle(2_000);
        await app.expectAbsent("live-codes");
      },
    },
    {
      name: "Home's button shows the clear state",
      run: async (app) => {
        await app.press("home-tab");
        await app.waitForText("home-codes", "Check engine codes");
        await app.expectAbsent("home-codes-badge");
      },
    },
    {
      name: "The sheet says there are no trouble codes",
      run: async (app) => {
        await app.press("home-codes");
        await app.waitFor("codes-title");
        await app.expectText("codes-subtitle", "Fault codes from your car's computer");
        await app.waitForText(
          "codes-state",
          "No trouble codes. Your car's computer isn't reporting any faults. Check-engine light is off.",
        );
        await app.waitForText("codes-checked", /^Checked \d{1,2}:\d{2}.?[AP]M$/u);
        await app.waitForText("codes-again", "Check again");
        await app.expectAbsent("codes-row-0");
      },
    },
    {
      name: "Close returns to Home",
      run: async (app) => {
        await app.press("codes-close");
        await app.waitFor("home-screen");
        await app.expectAbsent("codes");
      },
    },
  ],
} satisfies Scenario;
