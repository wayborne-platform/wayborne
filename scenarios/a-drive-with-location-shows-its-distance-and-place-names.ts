import type { Scenario } from "../scripts/scenario.ts";

/**
 * The synthetic commute at 40x on Wednesday 11 November 2026, 10:00, with the replay playing the
 * fixture's route. The expected distance comes from the fixture's speeds alone: the car covers
 * the sum of samples 0 to 208's km/h over one second each, 4386.4 m, by the time the first
 * stopped reading is written (the last located sample), and 4387.8 m in all. Either is
 * 2.726 mi, which rounds to 2.7. The first located sample is where the car still stands at the
 * kerb and the last is within 2 m of where it stops, so the replay geocoder names them "Maple
 * Street" and "Harbor Road", and the legacy title joins them with " → ". It replays with no
 * posted limits (`limits=none`), so the score stays 97, and the located hard brake and hard
 * acceleration make one braking and one acceleration marker: 2 events.
 */
export default {
  description:
    "After a replayed drive with a route, Trips shows 'Maple Street → Harbor Road', score 97, 'Nov 11 · 4 min · 2.7 mi'. Its trip screen has the same title and 'Distance 2.7 mi', and Home's recent trip row has the same title.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The drive finishes and Trips shows its place-name title and distance",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=40&clockAt=2026-11-11T10:00&limits=none",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", "Maple Street → Harbor Road", 90_000);
        // agent-device reads a row's label up to about 0.5 s behind its title when the trip closes.
        await app.waitForText("trips-row-0", "Open Maple Street → Harbor Road trip details", 5_000);
        await app.expectText("trips-row-0-facts", /^Nov 11(, 2026)? · 4 min · 2\.7 mi$/);
        await app.expectText("trips-row-0-score", "97");
      },
    },
    {
      name: "The trip screen shows the title and the distance",
      run: async (app) => {
        await app.press("trips-row-0");
        await app.waitForText("trip-score-dial", "Trip score 97, Excellent");
        await app.expectText("trip-title", "Maple Street → Harbor Road");
        await app.expectText("trip-quick-stats-duration", "Duration 4 min");
        await app.expectText("trip-quick-stats-distance", "Distance 2.7 mi");
        await app.expectText("trip-quick-stats-events", "Events 2");
      },
    },
    {
      name: "Home's recent trip row shows the title",
      run: async (app) => {
        await app.press("trip-close");
        await app.press("home-tab");
        await app.waitFor("home-screen");
        await app.scrollTo("home-recent-trip-0");
        await app.expectText("home-recent-trip-0-title", "Maple Street → Harbor Road");
        await app.expectText("home-recent-trip-0-facts", /^Nov 11(, 2026)? · 3 min$/);
        await app.expectText("home-recent-trip-0", "Open Maple Street → Harbor Road trip details");
      },
    },
  ],
} satisfies Scenario;
