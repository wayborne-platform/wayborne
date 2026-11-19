import type { Scenario } from "../scripts/scenario.ts";

/**
 * The same 10:00 Wednesday commute with `location=none`: the phone never gets a fix, so no sample
 * carries a position. The trip has no distance and no place to name, so every surface keeps the
 * legacy fallbacks, and the score, which never reads location, is still 97.
 */
export default {
  description:
    "A replayed drive without location shows 'Unknown route', score 97, 'Nov 11 · 4 min · Distance unavailable' on Trips, 'Distance Distance unavailable' on its trip screen, and 'Unknown route' on Home.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The drive finishes and Trips keeps the fallbacks",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=40&clockAt=2026-11-11T10:00&location=none",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", "Unknown route", 90_000);
        // agent-device reads a row's label up to about 0.5 s behind its title when the trip closes.
        await app.waitForText("trips-row-0", "Open Unknown route trip details", 5_000);
        await app.expectText(
          "trips-row-0-facts",
          /^Nov 11(, 2026)? · 4 min · Distance unavailable$/,
        );
        await app.expectText("trips-row-0-score", "97");
        await app.expectText("trips-row-0-events", "1 safety event");
      },
    },
    {
      name: "The trip screen scores it and shows no distance",
      run: async (app) => {
        await app.press("trips-row-0");
        await app.waitForText("trip-score-dial", "Trip score 97, Excellent");
        await app.expectText("trip-title", "Unknown route");
        await app.expectText("trip-quick-stats-distance", "Distance Distance unavailable");
      },
    },
    {
      name: "Home's recent trip row keeps the fallback title",
      run: async (app) => {
        await app.press("trip-close");
        await app.press("home-tab");
        await app.waitForText("home-score-dial", "Safety score 97, Excellent");
        await app.scrollTo("home-recent-trip-0");
        await app.expectText("home-recent-trip-0-title", "Unknown route");
      },
    },
  ],
} satisfies Scenario;
