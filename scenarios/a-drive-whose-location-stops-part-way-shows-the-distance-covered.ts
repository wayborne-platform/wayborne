import type { Scenario } from "../scripts/scenario.ts";

/**
 * The 10:00 Wednesday commute with `fault=location-stops&faultAt=160`: the last fix is for drive
 * second 159. By the fixture's speeds the car has covered the sum of samples 0 to 158's km/h over
 * one second each by then: 2994.4 m, 1.861 mi, which rounds to 1.9 (a fix a second either side
 * is 1.84 or 1.88, still 1.9). Readings in the next 30 s repeat that fix, which adds nothing, and
 * later ones carry none. The last located sample is in the middle of the route, which the replay
 * geocoder cannot name, so the title is the start alone, as the legacy rule has it. The drive
 * replays with no posted limits (`limits=none`), so the score stays 97.
 */
export default {
  description:
    "A replayed drive whose fixes stop at drive second 160 shows 'Maple Street' and 'Nov 11 · 4 min · 1.9 mi' on Trips, and 'Distance 1.9 mi' on its trip screen, still scored 97.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The drive finishes and Trips shows the distance covered while located",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=40&clockAt=2026-11-11T10:00&limits=none&fault=location-stops&faultAt=160",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", "Maple Street", 90_000);
        await app.expectText("trips-row-0-facts", /^Nov 11(, 2026)? · 4 min · 1\.9 mi$/);
        await app.expectText("trips-row-0-score", "97");
      },
    },
    {
      name: "The trip screen shows the same distance",
      run: async (app) => {
        await app.press("trips-row-0");
        await app.waitForText("trip-score-dial", "Trip score 97, Excellent");
        await app.expectText("trip-title", "Maple Street");
        await app.expectText("trip-quick-stats-distance", "Distance 1.9 mi");
      },
    },
  ],
} satisfies Scenario;
