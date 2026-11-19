import type { Scenario } from "../scripts/scenario.ts";

/**
 * The whole synthetic commute at 40 times real time. The first reading comes about 1.6 drive
 * seconds in and the last about 238 s in; after sample 239 the car stops answering, so the session
 * is lost and the trip is held open for the 3 minute grace period (4.5 s here), then ends at the
 * last reading. 237 s rounds to 4 minutes.
 */
export default {
  description:
    "A dev link replays the 240 second synthetic commute at 40x. Trips shows it as 'Current Trip' while it records, and after the adapter's grace period runs out it shows exactly one trip: 'Unknown route, Today, <time>, 4 min, Distance unavailable', with '1 completed trip'.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The drive starts and Trips shows it as the current trip",
      run: async (app) => {
        await app.openLink("wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=40");
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", "Current Trip", 15_000);
        await app.expectText(
          "trips-row-0-facts",
          /^Today, \d{1,2}:\d{2}\s[AP]M · (Under 1 min|\d min) · Distance unavailable$/,
        );
      },
    },
    {
      name: "After the drive and the grace period, Trips shows one 4 minute trip",
      run: async (app) => {
        await app.waitForText("trips-row-0-title", "Unknown route", 90_000);
        await app.expectText(
          "trips-row-0-facts",
          /^Today, \d{1,2}:\d{2}\s[AP]M · 4 min · Distance unavailable$/,
        );
        await app.expectText("trips-subtitle", "1 completed trip");
        await app.expectAbsent("trips-row-1");
      },
    },
  ],
} satisfies Scenario;
