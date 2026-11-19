import type { Scenario } from "../scripts/scenario.ts";

/**
 * The virtual car with `codes=unlisted` holds codes without a hand-written note: P0036, which only
 * the vendored SAE J2012 data set describes; P0999, a generic code no table holds; and P1234, a
 * maker's code. None has a severity or likely parts, so they sort by code with neutral chips.
 */
export default {
  description:
    "With codes that have no hand-written note, the sheet titles P0036 with its SAE J2012 description, P0999 'Transmission fault' and P1234 'Manufacturer-specific code', shows no severity or likely fix, and each opens to the legacy wording for its kind with no parts list. Live's card shows the same titles.",
  startsAt: "home-screen",
  steps: [
    {
      name: "Live's card titles the three codes",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&start=30&limits=none&codes=unlisted",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.waitForText(
          "live-codes-row-0",
          "P0036, HO2S Heater Control Circuit (Bank 1 Sensor 2). Show details",
        );
        await app.expectText("live-codes-row-0-note", "Pending: not confirmed yet");
        await app.expectText("live-codes-row-1", "P0999, Transmission fault. Show details");
        await app.expectText("live-codes-row-2", "P1234, Manufacturer-specific code. Show details");
      },
    },
    {
      name: "The data set's code opens to the reference wording",
      run: async (app) => {
        await app.press("home-tab");
        await app.waitForText("home-codes", "Check engine codes, 3 found");
        await app.press("home-codes");
        await app.waitForText(
          "codes-row-0",
          "P0036, HO2S Heater Control Circuit (Bank 1 Sensor 2)",
        );
        await app.expectText("codes-row-0-meta", "Pending");
        await app.expectAbsent("codes-row-0-fix");
        await app.press("codes-row-0");
        await app.waitForText(
          "codes-row-0-meaning",
          "This is the standard description for this code. Wayborne doesn't have repair guidance for it yet, so a repair manual or mechanic can tell you what usually fixes it.",
        );
        await app.expectAbsent("codes-row-0-part-1");
      },
    },
    {
      name: "The unlisted code opens to the unlisted wording",
      run: async (app) => {
        await app.expectText("codes-row-1", "P0999, Transmission fault");
        await app.expectText("codes-row-1-meta", "Confirmed");
        await app.press("codes-row-1");
        await app.waitForText(
          "codes-row-1-meaning",
          "Wayborne doesn't have a description for this code yet. It's a standard code, so any repair manual or parts store can look it up.",
        );
      },
    },
    {
      name: "The maker's code opens to the manufacturer wording",
      run: async (app) => {
        await app.expectText("codes-row-2", "P1234, Manufacturer-specific code");
        await app.press("codes-row-2");
        await app.waitForText(
          "codes-row-2-meaning",
          "This code is defined by your car's maker, and means different things on different brands. A dealer or a scan tool with your make's definitions can tell you exactly what it is.",
        );
      },
    },
  ],
} satisfies Scenario;
