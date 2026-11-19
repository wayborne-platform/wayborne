import { replayDrive } from "../scripts/replay-drive.ts";
import { raiseThreshold } from "../scripts/set-threshold.ts";
import type { Scenario } from "../scripts/scenario.ts";

/**
 * The 10:00 Wednesday commute with posted limits scores 91 at the default 5 mph threshold (see
 * a-drive-with-speeding-scores-lower-on-speed-and-lists-its-speeding). Its fastest speeding is
 * plateau B, 62.1 mph in the 50 zone, 12.1 over, so at 13 mph no sample is speeding: speed control
 * 100, Speed (100 + 86) / 2 = 93, the trip round((100 + 100 + 100 + 86 + 100) / 5) = 97. The
 * markers drop to the one acceleration and one braking marker, 2 events, and Home's row counts no
 * speeding pins. Speed keeps only the 36 samples above 80 mph, 7 points. Every number at both
 * thresholds matches the legacy code run on the same stored samples.
 */
export default {
  description:
    "After the 10:00 commute with posted limits, Trips shows 91 and '9 safety events' and Home '21 events'. Raising the Speeding Threshold to 13 mph rescores it at once, without a restart: Home shows 'Safety score 97, Excellent', Speed 93 and 'No events', Trips 97 and '2 safety events', and the trip screen 'Trip score 97', 'Events 2', Speed 93 with '36 deductions, -7 points', the speed habit '1 stretch above 80 mph' and 0s over the limit.",
  startsAt: "home-screen",
  steps: [
    {
      name: "At the default threshold the trip scores 91",
      run: async (app) => {
        await replayDrive(app, "2026-11-11T10:00", 1, "route");
        await app.waitForText("trips-row-0-score", "91", 5_000);
        await app.expectText("trips-row-0-events", "9 safety events");
        await app.press("home-tab");
        await app.waitForText("home-score-dial", "Safety score 91, Excellent");
        await app.expectText("home-metric-speed", "Speed 78");
        await app.scrollTo("home-recent-trip-0");
        await app.expectText("home-recent-trip-0-events", "21 events");
      },
    },
    {
      name: "Raising the threshold to 13 mph rescores Home",
      run: async (app) => {
        await raiseThreshold(app, 13);
        await app.waitForText("home-score-dial", "Safety score 97, Excellent");
        await app.expectText("home-score-summary", "No weak spots in your last trip.");
        await app.expectText("home-metric-speed", "Speed 93");
        await app.scrollTo("home-recent-trip-0");
        await app.expectText("home-recent-trip-0-events", "No events");
      },
    },
    {
      name: "Trips shows the new score and events",
      run: async (app) => {
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-score", "97");
        await app.expectText("trips-row-0-events", "2 safety events");
      },
    },
    {
      name: "The trip screen shows the new score and speed deductions",
      run: async (app) => {
        await app.press("trips-row-0");
        await app.waitForText("trip-score-dial", "Trip score 97, Excellent");
        await app.expectText("trip-quick-stats-events", "Events 2");
        await app.expectText("trip-factor-speed", "Speed score 93. Show score deductions.");
        await app.press("trip-factor-speed");
        await app.waitForText("trip-factor-speed-summary", "36 deductions. -7 points");
        await app.expectText(
          "trip-factor-speed-deduction-0",
          /^10:02\sAM, High-speed driving, 82 mph · Above the 80 mph threshold, -0\.2$/,
        );
        await app.press("trip-factor-speed");
      },
    },
    {
      name: "The speed habit and stats show no time over the limit",
      run: async (app) => {
        await app.scrollTo("trip-habit-braking");
        await app.expectText(
          "trip-habit-speed",
          "Dangerous habits: Speed control. 1 stretch above 80 mph",
        );
        await app.scrollTo("trip-stats-footnote");
        await app.expectText("trip-stats-time-over-limit", "Time over the limit 0s");
        await app.expectText("trip-stats-average-over-limit", "Average over limit 0.0 mph");
        await app.expectText(
          "trip-stats-footnote",
          "Speeding time covered 0.0% of scored speed samples.",
        );
      },
    },
  ],
} satisfies Scenario;
