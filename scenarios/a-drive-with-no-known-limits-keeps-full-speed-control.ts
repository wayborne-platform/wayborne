import type { Scenario } from "../scripts/scenario.ts";

/**
 * The 10:00 Wednesday commute with its route but `limits=none`, so no lookup ever finds a limit.
 * No sample has one, so speed control stays at 100 as the legacy formula scores a trip without
 * limits: Speed is the mean of 100 and high speed's 86, 93, and the trip 97. The hard brake and
 * hard acceleration are located, so they make one braking and one acceleration marker: 2 events.
 * With no speeding pins Home's row reads "No events". Live shows "--" for the limit throughout.
 * Every number matches the legacy code run on the same samples.
 */
export default {
  description:
    "A replay with no known limits: Live shows 'Speed limit --' on the 45 mph plateau, the trip scores 97 with Speed at 93 and '2 safety events', its stats show 0s and 0.0 mph over the limit covering 0.0% of samples, and Home's recent row reads 'No events'.",
  startsAt: "home-screen",
  steps: [
    {
      name: "Live shows no limit while the drive records",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=40&clockAt=2026-11-11T10:00&limits=none",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.expectText("live-readout-limit", "Speed limit --");
        await app.expectText(
          "live-speed-heading-subtitle",
          "Vehicle speed over the last 30 seconds",
        );
      },
    },
    {
      name: "The trip keeps full speed control",
      run: async (app) => {
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", "Maple Street → Harbor Road", 90_000);
        // agent-device reads a row's label up to about 0.5 s behind its title when the trip closes.
        await app.waitForText("trips-row-0", "Open Maple Street → Harbor Road trip details", 5_000);
        await app.expectText("trips-row-0-score", "97");
        await app.expectText("trips-row-0-events", "2 safety events");
        await app.press("trips-row-0");
        await app.waitForText("trip-score-dial", "Trip score 97, Excellent");
        await app.expectText("trip-quick-stats-events", "Events 2");
        await app.expectText("trip-factor-speed", "Speed score 93. Show score deductions.");
      },
    },
    {
      name: "Its stats show no time over a limit",
      run: async (app) => {
        await app.scrollTo("trip-stats-footnote");
        await app.expectText("trip-stats-time-over-limit", "Time over the limit 0s");
        await app.expectText("trip-stats-average-over-limit", "Average over limit 0.0 mph");
        await app.expectText(
          "trip-stats-footnote",
          "Speeding time covered 0.0% of scored speed samples.",
        );
      },
    },
    {
      name: "Home's recent row has no events",
      run: async (app) => {
        await app.press("trip-close");
        await app.press("home-tab");
        await app.waitFor("home-screen");
        await app.scrollTo("home-recent-trip-0");
        await app.expectText("home-recent-trip-0-events", "No events");
      },
    },
  ],
} satisfies Scenario;
