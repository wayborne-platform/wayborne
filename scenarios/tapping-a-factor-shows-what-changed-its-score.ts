import type { Scenario } from "../scripts/scenario.ts";

/**
 * The 10:00 Wednesday commute with no posted limits (`limits=none`), opened. Speed lost 7 points,
 * all from high speed (Speed control loses none without a known limit), split over the 36 samples above 80 mph in hundredths. The
 * first is at 10:02 local at 82 mph. Braking stays at 100 with nothing to list, although the
 * trip had 4 hard brakes: the legacy formula scores the mean of every deceleration.
 */
export default {
  description:
    "On the 10:00 commute's trip screen, tapping Speed opens '36 deductions, -7 points' starting with '10:02 AM, High-speed driving, 82 mph · Above the 80 mph threshold, -0.2'. Tapping it again closes it, and tapping Braking shows 'No deductions on this trip, 0 points'.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A replayed drive finishes and its trip screen opens",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=40&clockAt=2026-11-11T10:00&limits=none",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", "Maple Street → Harbor Road", 90_000);
        await app.press("trips-row-0");
        await app.waitForText("trip-factor-speed", "Speed score 93. Show score deductions.");
      },
    },
    {
      name: "Tapping Speed lists the high-speed samples that cost 7 points",
      run: async (app) => {
        await app.press("trip-factor-speed");
        await app.waitForText("trip-factor-speed", "Speed score 93. Hide score deductions.");
        await app.expectText("trip-factor-speed-summary", "36 deductions. -7 points");
        await app.expectText(
          "trip-factor-speed-deduction-0",
          /^10:02\sAM, High-speed driving, 82 mph · Above the 80 mph threshold, -0\.2$/,
        );
      },
    },
    {
      name: "Tapping Speed again closes it, and Braking has no deductions",
      run: async (app) => {
        await app.press("trip-factor-speed");
        await app.waitForText("trip-factor-speed", "Speed score 93. Show score deductions.");
        await app.expectAbsent("trip-factor-speed-summary");
        await app.press("trip-factor-braking");
        await app.waitForText("trip-factor-braking", "Braking score 100. Hide score deductions.");
        await app.expectText("trip-factor-braking-summary", "No deductions on this trip. 0 points");
        await app.expectAbsent("trip-factor-braking-deduction-0");
      },
    },
  ],
} satisfies Scenario;
