import type { Scenario } from "../scripts/scenario.ts";

/**
 * The 10:00 Wednesday commute (see a-finished-drive-shows-its-score-and-events-on-trips), opened.
 * Speed is the mean of speed control (100, no posted limits yet) and high speed (86): 93. Smooth
 * driving and Braking take the mean of every sample (2.93 and 4.12 mph/s), under the 6 and 8 mph/s
 * thresholds, so both are 100 despite 3 hard accelerations and 4 hard brakes. Awareness is time of
 * day (100) with phone pickups (100, none detected yet). Habits: 4 measured, 1 good.
 */
export default {
  description:
    "Open the finished 10:00 commute from Trips. The trip screen shows 'Maple Street → Harbor Road', 'Trip score 97, Excellent', 4 min, 2.7 mi and 1 event, the four factors at 93, 100, 100 and 100, habits '1 good and 3 dangerous' at 25 percent, three coaching tips, and the seven trip stats.",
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
        await app.waitForText("trip-score-dial", "Trip score 97, Excellent");
        await app.expectText("trip-title", "Maple Street → Harbor Road");
        await app.expectText("trip-when", /^Nov 11(, 2026)?$/);
        await app.expectText("trip-quick-stats-duration", "Duration 4 min");
        await app.expectText("trip-quick-stats-distance", "Distance 2.7 mi");
        await app.expectText("trip-quick-stats-events", "Events 1");
        await app.expectText("trip-factor-speed", "Speed score 93. Show score deductions.");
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
      name: "Driving habits show one good and three dangerous",
      run: async (app) => {
        await app.scrollTo("trip-habit-braking");
        await app.expectText(
          "trip-habits-summary",
          "1 good and 3 dangerous habits, 25 percent of the 4 habits measured on this trip were good.",
        );
        await app.expectText(
          "trip-habit-focus",
          "Good habits: Focused driving. No app use recorded while driving.",
        );
        await app.expectText(
          "trip-habit-speed",
          "Dangerous habits: Speed control. 1 stretch above 80 mph",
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
      name: "Coaching gives three tips",
      run: async (app) => {
        await app.scrollTo("trip-coaching-2");
        await app.expectText("trip-coaching-0", /^Avoid 80\+ mph exposure\. /);
        await app.expectText("trip-coaching-1", /^Use steadier throttle\. /);
        await app.expectText("trip-coaching-2", /^Create more stopping room\. /);
        await app.expectAbsent("trip-coaching-3");
      },
    },
    {
      name: "Trip stats show the seven legacy rows",
      run: async (app) => {
        await app.scrollTo("trip-stats-footnote");
        await app.expectText("trip-stats-time-over-limit", "Time over the limit 0s");
        await app.expectText("trip-stats-average-over-limit", "Average over limit 0.0 mph");
        await app.expectText("trip-stats-hard-accelerations", "Hard accelerations 3");
        await app.expectText("trip-stats-hard-brakes", "Hard brakes 4");
        await app.expectText("trip-stats-high-speed-exposure", "80+ mph exposure 17.7%");
        await app.expectText("trip-stats-phone-pickups", "Phone pickups 0");
        await app.expectText("trip-stats-left-the-app", "Left the app 0");
        await app.expectText(
          "trip-stats-footnote",
          "Speeding time covered 0.0% of scored speed samples.",
        );
      },
    },
  ],
} satisfies Scenario;
