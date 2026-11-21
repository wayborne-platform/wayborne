import { replayDrive } from "../scripts/replay-drive.ts";
import type { Scenario } from "../scripts/scenario.ts";

/**
 * The 10:00 Wednesday commute with no posted limits and the `opened-while-moving` lifecycle
 * script: the app is launched cold at 125.5 s (40 km/h). That is the one phone event that scores:
 * distraction drops to 97, so Awareness (the mean of time of day 100 and distraction 97) is 99.
 * The trip score leaves distraction out, as no legacy caller asked for it, so it stays 97. The
 * Awareness deductions show one "Phone pickup" row for the one point lost, coaching adds "Set up
 * before you set off" as a risk, the stats read "Phone pickups 1" and "Left the app 0", and the
 * pickup is drawn: 3 events. Every number matches the legacy code run on the same recorded data.
 */
export default {
  description:
    "Replay the 10:00 commute with the app opened cold at 40 km/h: the trip still scores 97 but Awareness drops to 99, its deductions list 'Phone pickup, Wayborne opened while driving', coaching says 'Set up before you set off', and the stats read 'Phone pickups 1'.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A drive with the app opened mid-way finishes as one trip",
      run: (app) => replayDrive(app, "2026-11-11T10:00", 1, "none", "&phone=opened-while-moving"),
    },
    {
      name: "Awareness drops while the trip score holds",
      run: async (app) => {
        await app.waitForText("trips-row-0", "Open Maple Street → Harbor Road trip details", 5_000);
        await app.expectText("trips-row-0-score", "97");
        await app.expectText("trips-row-0-events", "3 safety events");
        await app.press("trips-row-0");
        await app.waitForText("trip-score-dial", "Trip score 97, Excellent");
        await app.expectText("trip-quick-stats-events", "Events 3");
        await app.expectText("trip-factor-awareness", "Awareness score 99. Show score deductions.");
      },
    },
    {
      name: "Awareness's deductions say why",
      run: async (app) => {
        await app.press("trip-factor-awareness");
        await app.waitForText("trip-factor-awareness-summary", "1 deduction. -1 points");
        // "View on map" sits above the breakdown, so the row is below the fold.
        await app.scrollTo("trip-factor-awareness-deduction-0");
        await app.expectText(
          "trip-factor-awareness-deduction-0",
          /^\d{1,2}:\d{2}\s[AP]M, Phone pickup, Wayborne opened while driving · A cold launch while moving counts against awareness, -1$/,
        );
      },
    },
    {
      name: "Habits, coaching and stats count the pickup",
      run: async (app) => {
        await app.scrollTo("trip-habit-focus");
        await app.expectText(
          "trip-habit-focus",
          "Dangerous habits: Focused driving. 1 app interaction while driving.",
        );
        await app.scrollTo("trip-coaching-3");
        await app.expectText("trip-coaching-3", /^Set up before you set off\. /);
        await app.scrollTo("trip-stats-footnote");
        await app.expectText("trip-stats-phone-pickups", "Phone pickups 1");
        await app.expectText("trip-stats-left-the-app", "Left the app 0");
      },
    },
  ],
} satisfies Scenario;
