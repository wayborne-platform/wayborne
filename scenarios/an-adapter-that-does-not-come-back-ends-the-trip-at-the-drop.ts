import type { Scenario } from "../scripts/scenario.ts";

/**
 * The link drops at drive second 182 and never comes back. The trip stays open through the
 * 3 minute grace period (22.5 s at 8x), then ends at the last reading before the drop. The first
 * reading is about 1.6 s in, so the trip lasts about 180 s: 3 minutes. Ending at the grace expiry
 * instead would make it 6.
 */
export default {
  description:
    "The synthetic commute at 8x loses its adapter at drive second 182 for good. Trips shows the trip as current while the grace period runs, then one 3 minute trip, ended at the drop rather than 3 minutes later.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The adapter drops for good",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=8&fault=connection-drops&faultAt=182",
        );
        await app.waitForText("live-connection", /^Waiting for Replay WiCAN\./, 40_000);
      },
    },
    {
      name: "Trips holds the trip open during the grace period",
      run: async (app) => {
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", "Current Trip", 10_000);
        await app.expectText(
          "trips-row-0-facts",
          /^Today, \d{1,2}:\d{2}\s[AP]M · 3 min · Distance unavailable$/,
        );
      },
    },
    {
      name: "The trip ends at the drop: 3 minutes, not 6",
      run: async (app) => {
        await app.waitForText("trips-row-0-title", "Unknown route", 60_000);
        await app.expectText(
          "trips-row-0-facts",
          /^Today, \d{1,2}:\d{2}\s[AP]M · 3 min · Distance unavailable$/,
        );
        await app.expectText("trips-subtitle", "1 completed trip");
        await app.expectAbsent("trips-row-1");
      },
    },
  ],
} satisfies Scenario;
