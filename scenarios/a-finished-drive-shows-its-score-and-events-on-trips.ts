import type { Scenario } from "../scripts/scenario.ts";

/**
 * The synthetic commute at 40x with the replay clock pinned to Wednesday 11 November 2026,
 * 10:00 local, outside night and rush hours. The recorder stores 203 samples; 36 are above
 * 80 mph, so high speed scores 86 and the trip round((100 + 100 + 100 + 86 + 100) / 5) = 97.
 * There are no locations, so no map pins: the hard brake and hard acceleration make the legacy
 * count 1. The open trip already has a chip, scored so far, as the legacy list does.
 */
export default {
  description:
    "A dev link replays the synthetic commute at 40x on Wednesday at 10:00. While it records, Trips shows 'Current Trip' with a score chip. When it ends, the row reads 'Unknown route', score 97, 'Nov 11 · 4 min · Distance unavailable', '1 safety event', with the legacy label 'Open Unknown route trip details'.",
  startsAt: "home-screen",
  steps: [
    {
      name: "While the drive records, Trips shows the current trip with a score so far",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=40&clockAt=2026-11-11T10:00",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", "Current Trip", 15_000);
        await app.expectVisible("trips-row-0-score");
      },
    },
    {
      name: "The finished trip shows score 97 and one safety event",
      run: async (app) => {
        await app.waitForText("trips-row-0-title", "Unknown route", 90_000);
        await app.expectText("trips-row-0-score", "97");
        await app.expectText("trips-row-0-events", "1 safety event");
        await app.expectText(
          "trips-row-0-facts",
          /^Nov 11(, 2026)? · 4 min · Distance unavailable$/,
        );
        await app.expectText("trips-row-0", "Open Unknown route trip details");
        await app.expectText("trips-subtitle", "1 completed trip");
        await app.expectAbsent("trips-row-1");
      },
    },
  ],
} satisfies Scenario;
