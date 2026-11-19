import type { Scenario } from "../scripts/scenario.ts";

/**
 * The same commute pinned to Saturday 14 November 2026, 23:30 local. Every sample is at night, so
 * time of day scores round(100 * (1 - 1 * 0.5)) = 50 and the trip round((100 + 100 + 100 + 86 +
 * 50) / 5) = 87, Good. Awareness is the mean of 50 and 100: 75. Under 90 with events, the
 * events line turns red, and a night-driving tip joins the coaching. The drive replays with no
 * posted limits (`limits=none`), so speed control stays 100 and the night tip has room among the
 * four; the located hard brake and hard acceleration make one braking and one acceleration
 * marker: 2 events.
 */
export default {
  description:
    "The synthetic commute at 40x on Saturday at 23:30 scores 87 on Trips with '2 safety events'. Its trip screen reads 'Trip score 87, Good' with Awareness at 75, and coaching adds 'Treat night drives as higher risk'.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A night drive finishes with score 87",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=40&clockAt=2026-11-14T23:30&limits=none",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", "Maple Street → Harbor Road", 90_000);
        await app.expectText("trips-row-0-score", "87");
        await app.expectText("trips-row-0-events", "2 safety events");
      },
    },
    {
      name: "Its trip screen shows Awareness at 75 and a night-driving tip",
      run: async (app) => {
        await app.press("trips-row-0");
        await app.waitForText("trip-score-dial", "Trip score 87, Good");
        await app.expectText("trip-factor-speed", "Speed score 93. Show score deductions.");
        await app.expectText("trip-factor-awareness", "Awareness score 75. Show score deductions.");
        await app.scrollTo("trip-coaching-3");
        await app.expectText("trip-coaching-3", /^Treat night drives as higher risk\. /);
      },
    },
  ],
} satisfies Scenario;
