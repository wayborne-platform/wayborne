import type { Scenario } from "../scripts/scenario.ts";

/**
 * The 10:00 Wednesday commute with posted limits (see
 * a-finished-drive-shows-its-score-and-events-on-trips), opened. Speed is the mean of speed
 * control (70: 21 samples over the 50 mph limit) and high speed (86): 78. Smooth driving and
 * Braking take the mean of every sample (2.93 and 4.12 mph/s), under the 6 and 8 mph/s
 * thresholds, so both are 100 despite 3 hard accelerations and 4 hard brakes. Awareness is time of
 * day (100) with phone pickups (100, none recorded). Habits: 5 measured, 2 good, Calm cornering
 * among them because every legacy sample carries a motion snapshot. Every number
 * matches the legacy code run on the same samples.
 */
export default {
  description:
    "Open the finished 10:00 commute from Trips. The trip screen shows 'Maple Street → Harbor Road', 'Trip score 91, Excellent', 4 min, 2.7 mi and 9 events, the four factors at 78, 100, 100 and 100, habits '2 good and 3 dangerous' at 40 percent, four coaching tips, and the seven trip stats.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A replayed drive finishes as one trip",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=40&clockAt=2026-11-11T10:00",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", "Maple Street → Harbor Road", 90_000);
      },
    },
    {
      name: "Opening it shows the score, quick stats and breakdown",
      run: async (app) => {
        await app.press("trips-row-0");
        await app.waitFor("trip-screen");
        await app.waitForText("trip-score-dial", "Trip score 91, Excellent");
        await app.expectText("trip-title", "Maple Street → Harbor Road");
        await app.expectText("trip-when", /^Nov 11(, 2026)?$/);
        await app.expectText("trip-quick-stats-duration", "Duration 4 min");
        await app.expectText("trip-quick-stats-distance", "Distance 2.7 mi");
        await app.expectText("trip-quick-stats-events", "Events 9");
        await app.expectText("trip-factor-speed", "Speed score 78. Show score deductions.");
        await app.expectText(
          "trip-factor-smoothDriving",
          "Smooth driving score 100. Show score deductions.",
        );
        await app.expectText("trip-factor-braking", "Braking score 100. Show score deductions.");
        await app.expectText(
          "trip-factor-awareness",
          "Awareness score 100. Show score deductions.",
        );
      },
    },
    {
      name: "Driving habits show two good and three dangerous",
      run: async (app) => {
        await app.scrollTo("trip-habit-braking");
        await app.expectText(
          "trip-habits-summary",
          "2 good and 3 dangerous habits, 40 percent of the 5 habits measured on this trip were good.",
        );
        await app.expectText(
          "trip-habit-focus",
          "Good habits: Focused driving. No app use recorded while driving.",
        );
        await app.expectText(
          "trip-habit-cornering",
          "Good habits: Calm cornering. No unsafe turns detected.",
        );
        await app.expectText(
          "trip-habit-speed",
          "Dangerous habits: Speed control. 21 sec over the limit · 1 stretch above 80 mph",
        );
        await app.expectText(
          "trip-habit-acceleration",
          "Dangerous habits: Smooth acceleration. 3 harsh acceleration events detected.",
        );
        await app.expectText(
          "trip-habit-braking",
          "Dangerous habits: Gentle braking. 4 harsh braking events detected.",
        );
      },
    },
    {
      name: "Coaching gives four tips",
      run: async (app) => {
        await app.scrollTo("trip-coaching-3");
        await app.expectText("trip-coaching-0", /^Ease back before speed builds\. /);
        await app.expectText("trip-coaching-1", /^Avoid 80\+ mph exposure\. /);
        await app.expectText("trip-coaching-2", /^Use steadier throttle\. /);
        await app.expectText("trip-coaching-3", /^Create more stopping room\. /);
      },
    },
    {
      name: "Trip stats show the seven legacy rows",
      run: async (app) => {
        await app.scrollTo("trip-stats-footnote");
        await app.expectText("trip-stats-time-over-limit", "Time over the limit 21s");
        await app.expectText("trip-stats-average-over-limit", "Average over limit 6.4 mph");
        await app.expectText("trip-stats-hard-accelerations", "Hard accelerations 3");
        await app.expectText("trip-stats-hard-brakes", "Hard brakes 4");
        await app.expectText("trip-stats-high-speed-exposure", "80+ mph exposure 17.7%");
        await app.expectText("trip-stats-phone-pickups", "Phone pickups 0");
        await app.expectText("trip-stats-left-the-app", "Left the app 0");
        await app.expectText(
          "trip-stats-footnote",
          "Speeding time covered 30.4% of scored speed samples.",
        );
      },
    },
  ],
} satisfies Scenario;
