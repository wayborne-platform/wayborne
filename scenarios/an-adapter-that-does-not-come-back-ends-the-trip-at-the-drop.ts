import type { Scenario } from "../scripts/scenario.ts";

/**
 * The link drops at drive second 182 and never comes back. The trip stays open through the
 * 3 minute grace period (9 s at 20x), then ends at the last reading before the drop. The first
 * reading is about 1.6 s in, so the trip lasts about 180 s: 3 minutes. Ending at the grace expiry
 * instead would make it 6. The last reading before the drop lands in drive second 181, so the
 * last located sample is where the car was at 181 s: 3801.1 m by the fixture's speeds, 2.4 mi.
 * That is far from Harbor Road, so only the start has a name. The list reads an open trip again
 * only when its whole minutes change, so while the trip is held open its row shows the distance
 * as of the last read, and only its form is checked.
 */
export default {
  description:
    "The synthetic commute at 20x loses its adapter at drive second 182 for good. Trips shows the trip as current while the grace period runs, then one 3 minute, 2.4 mi trip titled 'Maple Street', ended at the drop rather than 3 minutes later.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The adapter drops for good",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=20&fault=connection-drops&faultAt=182",
        );
        await app.waitForText("live-connection", /^Waiting for Replay WayCAN\./, 40_000);
      },
    },
    {
      name: "Trips holds the trip open during the grace period",
      run: async (app) => {
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", "Current Trip", 10_000);
        await app.expectText(
          "trips-row-0-facts",
          /^Today, \d{1,2}:\d{2}\s[AP]M · 3 min · \d\.\d mi$/,
        );
      },
    },
    {
      name: "The trip ends at the drop: 3 minutes, not 6",
      run: async (app) => {
        await app.waitForText("trips-row-0-title", "Maple Street", 60_000);
        await app.expectText(
          "trips-row-0-facts",
          /^Today, \d{1,2}:\d{2}\s[AP]M · 3 min · 2\.4 mi$/,
        );
        await app.expectText("trips-subtitle", "1 completed trip");
        await app.expectAbsent("trips-row-1");
      },
    },
  ],
} satisfies Scenario;
