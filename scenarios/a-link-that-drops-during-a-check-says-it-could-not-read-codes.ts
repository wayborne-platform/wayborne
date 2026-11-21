import type { Scenario } from "../scripts/scenario.ts";

/**
 * The replay runs at a tenth of real time, so the first check, which starts once live data flows
 * (about drive second 31.3) and takes about 1.8 s of drive time, spans some 18 s of wall time. The
 * adapter goes out of reach for good at drive second 32.3, during that check. The sheet, opened
 * while the check runs, joins it, shows it reading, and then says it could not read the codes.
 */
export default {
  description:
    "When the adapter link drops while the first check is running, the codes sheet shows 'Reading your car's computer' and then 'Couldn't read codes', never 'No trouble codes', and Home's button shows no count.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A slow replay connects",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&start=30&speed=0.1&limits=none&codes=one&fault=connection-drops&faultAt=32.3",
        );
        await app.waitForText("live-connection", /^Connected\./, 30_000);
      },
    },
    {
      name: "The sheet opens on the running check",
      run: async (app) => {
        await app.press("home-tab");
        await app.press("home-codes");
        await app.waitForText(
          "codes-state",
          "Reading your car's computer. Keep the ignition on. This takes a few seconds.",
        );
        await app.expectText("codes-again", "Reading codes, busy");
      },
    },
    {
      name: "The dropped link reads as a failed check",
      run: async (app) => {
        await app.waitForText(
          "codes-state",
          "Couldn't read codes. The adapter stopped answering. Make sure the ignition is on and try again.",
          30_000,
        );
        await app.expectText("codes-again", "Check again");
        await app.press("codes-close");
        await app.waitForText("home-codes", "Check engine codes");
      },
    },
  ],
} satisfies Scenario;
