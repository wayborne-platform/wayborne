import type { Driver, Scenario } from "../scripts/scenario.ts";

/**
 * The virtual car with `codes=several` holds three stored codes and three pending ones, so the
 * WiCAN answers Modes 03 and 07 each with a first frame and a consecutive frame, and P0420 is also
 * permanent. The sheet merges the lists into one row per code, sorted by code.
 */
const rows = [
  ["P0171, System Too Lean (Bank 1)", "Confirmed"],
  ["P0301, Cylinder 1 Misfire Detected", "Pending"],
  ["P0302, Cylinder 2 Misfire Detected", "Confirmed"],
  ["P0420, Catalyst System Efficiency Below Threshold (Bank 1)", "Confirmed, Permanent"],
  ["P0442, EVAP System Leak Detected (Small)", "Pending"],
  ["P0455, EVAP System Leak Detected (Large)", "Pending"],
] as const;

/** Checks every sheet row's label and kinds, in order. */
async function expectRows(app: Driver) {
  for (const [index, [label, kinds]] of rows.entries()) {
    await app.expectText(`codes-row-${index}`, label);
    await app.expectText(`codes-row-${index}-kinds`, kinds);
  }
  await app.expectAbsent(`codes-row-${rows.length}`);
}

export default {
  description:
    "With six codes across stored, pending and permanent, sent as multi-frame replies, the sheet shows 'Light on · 6 codes' and lists P0171, P0301, P0302, P0420, P0442 and P0455 with their descriptions and kinds, P0420 as 'Confirmed, Permanent'; a row opens to its meaning. Live's card marks the three pending codes 'Pending: not confirmed yet'.",
  startsAt: "home-screen",
  steps: [
    {
      name: "Live's card lists all six codes, the pending ones marked",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&start=30&limits=none&codes=several",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.waitForText("live-codes-row-0", "P0171, System Too Lean (Bank 1). Show details");
        for (const index of [1, 4, 5])
          await app.expectText(`live-codes-row-${index}-note`, "Pending: not confirmed yet");
        for (const index of [0, 2, 3]) await app.expectAbsent(`live-codes-row-${index}-note`);
        await app.expectAbsent("live-codes-row-6");
      },
    },
    {
      name: "Home's sheet lists every code with its kinds",
      run: async (app) => {
        await app.press("home-tab");
        await app.waitForText("home-codes", "Check engine codes, 6 found");
        await app.press("home-codes");
        await app.waitForText("codes-subtitle", "Light on · 6 codes");
        await app.waitForText("codes-row-0", rows[0][0]);
        await expectRows(app);
      },
    },
    {
      name: "A row opens to its meaning",
      run: async (app) => {
        await app.press("codes-row-3");
        await app.waitForText(
          "codes-row-3-meaning",
          "This is the standard description for this code. Wayborne doesn't have repair guidance for it yet, so a repair manual or mechanic can tell you what usually fixes it.",
        );
      },
    },
    {
      name: "Check again reads them all again",
      run: async (app) => {
        await app.press("codes-again");
        await app.waitForText("codes-again", "Check again");
        await app.waitForText("codes-subtitle", "Light on · 6 codes");
        await expectRows(app);
      },
    },
  ],
} satisfies Scenario;
