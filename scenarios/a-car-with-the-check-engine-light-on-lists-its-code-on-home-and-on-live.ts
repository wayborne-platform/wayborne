import type { Scenario } from "../scripts/scenario.ts";

/**
 * The virtual car with `codes=one` has the lamp on (0101 byte A 0x81) and one stored code, P0301,
 * which the legacy app's numbered-family note calls "Cylinder 1 misfire", severity high.
 */
export default {
  description:
    "With the check engine light on for one stored misfire, Live shows the red 'Check engine light is on' card listing P0301 'Cylinder 1 misfire', Home's button carries the dot and reads 'Check engine codes, 1 found', and the sheet lists it as 'Fix soon · Confirmed' with 'Likely fix: Spark plug (cylinder 1)' under 'Light on · 1 code', opening to its meaning and three likely parts. 'Details and parts' on Live opens the same sheet.",
  startsAt: "home-screen",
  steps: [
    {
      name: "Live shows the check engine card with the code",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&start=30&limits=none&codes=one",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.waitForText("live-codes-title", "Check engine light is on");
        await app.expectText("live-codes-row-0", "P0301, Cylinder 1 misfire. Show details");
        await app.expectAbsent("live-codes-row-0-note");
        await app.expectAbsent("live-codes-row-1");
        await app.expectText("live-codes-again", "Scan again");
      },
    },
    {
      name: "Details and parts opens the sheet over Live",
      run: async (app) => {
        await app.press("live-codes-details");
        await app.waitForText("codes-subtitle", "Light on · 1 code");
        await app.waitForText("codes-row-0", "P0301, Cylinder 1 misfire");
        await app.press("codes-close");
        await app.waitFor("live-screen");
      },
    },
    {
      name: "Home's button shows the count and the dot",
      run: async (app) => {
        await app.press("home-tab");
        await app.waitForText("home-codes", "Check engine codes, 1 found");
        await app.expectVisible("home-codes-badge");
      },
    },
    {
      name: "The sheet lists the code with its description and kind",
      run: async (app) => {
        await app.press("home-codes");
        await app.waitForText("codes-subtitle", "Light on · 1 code");
        await app.waitForText("codes-row-0", "P0301, Cylinder 1 misfire");
        await app.expectText("codes-row-0-meta", "Fix soon · Confirmed");
        await app.expectText("codes-row-0-fix", "Likely fix: Spark plug (cylinder 1)");
        await app.expectAbsent("codes-row-1");
        await app.waitForText("codes-checked", /^Checked \d{1,2}:\d{2}.?[AP]M$/u);
      },
    },
    {
      name: "The code opens to its meaning and likely parts",
      run: async (app) => {
        await app.press("codes-row-0");
        await app.waitForText(
          "codes-row-0-meaning",
          "Cylinder 1 isn't firing properly, so the engine may shake or lose power. A flashing check-engine light means the misfire is bad enough to damage the catalytic converter.",
        );
        await app.expectText("codes-row-0-part-1", "Spark plug (cylinder 1)");
        await app.expectText("codes-row-0-part-2", "Ignition coil (cylinder 1)");
        await app.expectText("codes-row-0-part-3", "Fuel injector (cylinder 1)");
        await app.expectAbsent("codes-row-0-fix");
      },
    },
  ],
} satisfies Scenario;
