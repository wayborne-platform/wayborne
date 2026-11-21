import type { Driver, Scenario } from "../scripts/scenario.ts";

/**
 * The virtual car with `codes=several` holds three stored codes and three pending ones, so the
 * WayCAN answers Modes 03 and 07 each with a first frame and a consecutive frame, and P0420 is also
 * permanent. The sheet merges the lists into one row per code, most urgent first, then by code,
 * with the legacy notes' titles, severities and likely fixes.
 */
const rows = [
  ["P0301, Cylinder 1 misfire", "Fix soon · Pending", "Likely fix: Spark plug (cylinder 1)"],
  ["P0302, Cylinder 2 misfire", "Fix soon · Confirmed", "Likely fix: Spark plug (cylinder 2)"],
  [
    "P0171, System too lean (bank 1)",
    "Get it checked · Confirmed",
    "Likely fix: Vacuum leak (cracked intake hose or gasket)",
  ],
  [
    "P0420, Catalytic converter efficiency below threshold (bank 1)",
    "Get it checked · Confirmed, Permanent",
    "Likely fix: Catalytic converter",
  ],
  [
    "P0442, Evaporative emission small leak",
    "Low priority · Pending",
    "Likely fix: Gas cap (loose or worn seal)",
  ],
  [
    "P0455, Evaporative emission large leak",
    "Low priority · Pending",
    "Likely fix: Gas cap (missing or loose)",
  ],
] as const;

/** Checks every sheet row's label, severity and kinds, and likely fix, in order. */
async function expectRows(app: Driver) {
  for (const [index, [label, meta, fix]] of rows.entries()) {
    await app.expectText(`codes-row-${index}`, label);
    await app.expectText(`codes-row-${index}-meta`, meta);
    await app.expectText(`codes-row-${index}-fix`, fix);
  }
  await app.expectAbsent(`codes-row-${rows.length}`);
}

export default {
  description:
    "With six codes across stored, pending and permanent, sent as multi-frame replies, the sheet shows 'Light on · 6 codes' and lists them most urgent first: the two misfires 'Fix soon', P0171 and P0420 'Get it checked' (P0420 'Confirmed, Permanent'), the two EVAP leaks 'Low priority', each with its likely fix; P0420 opens to its meaning and three parts. Live's card lists them in the same order and marks the three pending codes 'Pending: not confirmed yet'.",
  startsAt: "home-screen",
  steps: [
    {
      name: "Live's card lists all six codes, the pending ones marked",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&start=30&limits=none&codes=several",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.waitForText("live-codes-row-0", "P0301, Cylinder 1 misfire. Show details");
        for (const index of [0, 4, 5])
          await app.expectText(`live-codes-row-${index}-note`, "Pending: not confirmed yet");
        for (const index of [1, 2, 3]) await app.expectAbsent(`live-codes-row-${index}-note`);
        await app.expectAbsent("live-codes-row-6");
      },
    },
    {
      name: "Home's sheet lists every code with its severity, kinds and likely fix",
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
      name: "A row opens to its meaning and likely parts",
      run: async (app) => {
        await app.press("codes-row-3");
        await app.waitForText(
          "codes-row-3-meaning",
          "The catalytic converter isn't cleaning the exhaust as well as it should.",
        );
        await app.expectText("codes-row-3-part-1", "Catalytic converter");
        await app.expectText(
          "codes-row-3-part-2",
          "Downstream oxygen sensor (rule this out first; it is far cheaper)",
        );
        await app.expectText("codes-row-3-part-3", "Exhaust leak ahead of the sensor");
        await app.expectAbsent("codes-row-3-fix");
      },
    },
    {
      name: "Check again reads them all again",
      run: async (app) => {
        await app.press("codes-row-3");
        await app.press("codes-again");
        await app.waitForText("codes-again", "Check again");
        await app.waitForText("codes-subtitle", "Light on · 6 codes");
        await expectRows(app);
      },
    },
  ],
} satisfies Scenario;
