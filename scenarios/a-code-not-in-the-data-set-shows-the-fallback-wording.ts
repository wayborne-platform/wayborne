import type { Scenario } from "../scripts/scenario.ts";

/**
 * The virtual car with `codes=unlisted` holds P1234, a maker's code, and P0128, a generic code the
 * vendored data set does not hold. Each gets the legacy fallback wording.
 */
export default {
  description:
    "With a maker's code and a generic code the data set lacks, the sheet titles P0128 'Fuel and air metering fault' and P1234 'Manufacturer-specific code', and each opens to the legacy fallback meaning. Live's card shows the same titles.",
  startsAt: "home-screen",
  steps: [
    {
      name: "Live's card titles both codes with the fallback",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&start=30&limits=none&codes=unlisted",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.waitForText(
          "live-codes-row-0",
          "P0128, Fuel and air metering fault. Show details",
        );
        await app.expectText("live-codes-row-1", "P1234, Manufacturer-specific code. Show details");
      },
    },
    {
      name: "The generic code opens to the unlisted wording",
      run: async (app) => {
        await app.press("home-tab");
        await app.waitForText("home-codes", "Check engine codes, 2 found");
        await app.press("home-codes");
        await app.waitForText("codes-row-0", "P0128, Fuel and air metering fault");
        await app.press("codes-row-0");
        await app.waitForText(
          "codes-row-0-meaning",
          "Wayborne doesn't have a description for this code yet. It's a standard code, so any repair manual or parts store can look it up.",
        );
      },
    },
    {
      name: "The maker's code opens to the manufacturer wording",
      run: async (app) => {
        await app.expectText("codes-row-1", "P1234, Manufacturer-specific code");
        await app.press("codes-row-1");
        await app.waitForText(
          "codes-row-1-meaning",
          "This code is defined by your car's maker, and means different things on different brands. A dealer or a scan tool with your make's definitions can tell you exactly what it is.",
        );
      },
    },
  ],
} satisfies Scenario;
