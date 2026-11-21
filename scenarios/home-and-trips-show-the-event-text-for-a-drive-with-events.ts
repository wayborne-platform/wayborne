import type { Scenario } from "../scripts/scenario.ts";

/**
 * The 23:30 Wednesday commute with the fixture's posted limits. Night driving pulls the trip to
 * 81 (time of day 50), so the Trips events line turns red: it counts the 9 combined markers (7
 * speeding, 1 acceleration, 1 braking). Home's recent row counts only the clustered speeding
 * pins, as the legacy Home did: 21, since no two speeding samples are within 50 ft. Both numbers
 * match the legacy code run on the same samples.
 */
export default {
  description:
    "After the 23:30 commute with posted limits, the Trips row reads score 81 and '9 safety events', and Home's recent trip row reads '21 events'.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The finished trip's Trips row shows its safety events",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=40&clockAt=2026-11-11T23:30",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", "Maple Street → Harbor Road", 90_000);
        // agent-device reads a row's label up to about 0.5 s behind its title when the trip closes.
        await app.waitForText("trips-row-0", "Open Maple Street → Harbor Road trip details", 5_000);
        await app.expectText("trips-row-0-score", "81");
        await app.expectText("trips-row-0-events", "9 safety events");
      },
    },
    {
      name: "Home's recent row shows its speeding events",
      run: async (app) => {
        await app.press("home-tab");
        await app.waitFor("home-screen");
        await app.scrollTo("home-recent-trip-0");
        await app.expectText("home-recent-trip-0-title", "Maple Street → Harbor Road");
        await app.expectText("home-recent-trip-0-events", "21 events");
      },
    },
  ],
} satisfies Scenario;
