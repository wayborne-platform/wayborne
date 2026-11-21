import { replayDrive } from "../scripts/replay-drive.ts";
import { raiseThreshold } from "../scripts/set-threshold.ts";
import type { Scenario } from "../scripts/scenario.ts";

/**
 * The threshold is stored with the device settings, so a relaunched app still shows 13 mph, and
 * the recorder scores the next trip at it when the trip ends: the 10:00 commute with posted
 * limits scores 97 with 2 events at 13 mph, where the default would give 91 and 9 (see
 * raising-the-speeding-threshold-rescores-the-trip-on-the-trip-screen-trips-and-home).
 */
export default {
  description:
    "Raise the Speeding Threshold to 13 mph, relaunch the app, and Settings still shows 13. The next drive, the 10:00 commute with posted limits, is scored at 13 mph: Trips shows 97 and '2 safety events', Home 'Safety score 97, Excellent' and 'No events', and its trip screen 'Trip score 97' with 'Events 2'.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The threshold is raised to 13 mph",
      run: (app) => raiseThreshold(app, 13),
    },
    {
      name: "A relaunched app still shows 13 mph",
      run: async (app) => {
        await app.relaunch("home-screen");
        await app.press("home-settings");
        await app.waitFor("settings-menu");
        await app.expectText("settings-threshold", "13");
        await app.press("settings-done");
        await app.waitFor("home-screen");
        await app.expectAbsent("settings-screen");
      },
    },
    {
      name: "The next drive is scored at 13 mph on Trips and Home",
      run: async (app) => {
        await replayDrive(app, "2026-11-11T10:00", 1, "route");
        await app.waitForText("trips-row-0-score", "97", 5_000);
        await app.expectText("trips-row-0-events", "2 safety events");
        await app.press("home-tab");
        await app.waitForText("home-score-dial", "Safety score 97, Excellent");
        await app.expectText("home-metric-speed", "Speed 93");
        await app.scrollTo("home-recent-trip-0");
        await app.expectText("home-recent-trip-0-events", "No events");
      },
    },
    {
      name: "Its trip screen shows the score at 13 mph",
      run: async (app) => {
        await app.press("trips-tab");
        await app.press("trips-row-0");
        await app.waitForText("trip-score-dial", "Trip score 97, Excellent");
        await app.expectText("trip-quick-stats-events", "Events 2");
        await app.expectText("trip-factor-speed", "Speed score 93. Show score deductions.");
      },
    },
  ],
} satisfies Scenario;
