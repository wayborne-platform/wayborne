import { replayDrive } from "../scripts/replay-drive.ts";
import type { Scenario } from "../scripts/scenario.ts";

/**
 * Three replays of the same commute at three pinned times: Wednesday 11 November 10:00 (97),
 * Saturday 14 November 23:30, all night (time of day 50, trip 87), and Monday 16 November 08:00,
 * all morning rush hour (time of day 100 * (1 - 0.35 * 0.5), 82.5 in floating point just under
 * it, so 82, and trip 94). Each trip weighs the same: score round((97 + 87 + 94) / 3) = 93. Time
 * of day averages to round((100 + 50 + 82) / 3) = 77, so Awareness is round((77 + 100) / 2) = 89, the only group
 * under 90. With no phone pickups the tip blames late drives. The habit trend counts 3 trips, each
 * 2 of 5 good: every legacy sample carries a motion snapshot, so each trip is judged on cornering.
 * The drives replay with no posted limits (`limits=none`), so speed control stays 100 in each.
 */
export default {
  description:
    "After drives on Wednesday at 10:00, Saturday at 23:30 and Monday at 08:00, Home shows 'Safety score 93, Excellent', 'Awareness is your weakest area at 89.' with the late-night tip, tiles 93, 100, 100 and a red 89, the two newest trips, and habits over 3 trips.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A Wednesday 10:00 drive finishes",
      run: (app) => replayDrive(app, "2026-11-11T10:00", 1, "none"),
    },
    {
      name: "A Saturday 23:30 drive finishes",
      run: (app) => replayDrive(app, "2026-11-14T23:30", 2, "none"),
    },
    {
      name: "A Monday 08:00 drive finishes",
      run: (app) => replayDrive(app, "2026-11-16T08:00", 3, "none"),
    },
    {
      name: "Home shows the rolling score 93 and Awareness as the weakest area",
      run: async (app) => {
        await app.press("home-tab");
        await app.waitForText("home-score-dial", "Safety score 93, Excellent");
        await app.expectText("home-score-summary", "Awareness is your weakest area at 89.");
        await app.expectText(
          "home-score-tip",
          "Late-night drives weigh on this score. Shift them earlier when you can.",
        );
        await app.expectText("home-metric-speed", "Speed 93");
        await app.expectText("home-metric-smoothDriving", "Smooth driving 100");
        await app.expectText("home-metric-braking", "Braking 100");
        await app.expectText("home-metric-awareness", "Awareness 89");
      },
    },
    {
      name: "Recent trips lists the two newest drives",
      run: async (app) => {
        await app.scrollTo("home-recent-trip-1");
        await app.expectText(
          "home-recent-trip-0-facts",
          /^(Mon, 8:0\d\sAM|Nov 16(, 2026)?) · 3 min$/,
        );
        await app.expectText(
          "home-recent-trip-1-facts",
          /^(Sat, 11:3\d\sPM|Nov 14(, 2026)?) · 3 min$/,
        );
        await app.expectAbsent("home-recent-trip-2");
      },
    },
    {
      name: "Driving habits cover the three trips, oldest first",
      run: async (app) => {
        await app.scrollTo("home-habit-column-2");
        await app.expectText("home-habits-trip-count", "3 trips");
        await app.expectText(
          "home-habits-trend",
          "Building your baseline. 4 scored trips unlock a direction.",
        );
        await app.expectText("home-habit-column-0", "11/11: 2 of 5 habits good, 40 percent.");
        await app.expectText("home-habit-column-1", "11/14: 2 of 5 habits good, 40 percent.");
        await app.expectText("home-habit-column-2", "11/16: 2 of 5 habits good, 40 percent.");
        await app.scrollTo("home-habits-review");
        await app.expectText(
          "home-habit-speed",
          "Speed control: good on 0 and dangerous on 3 of 3 trips that measured it.",
        );
        await app.expectText(
          "home-habit-focus",
          "Focused driving: good on 3 and dangerous on 0 of 3 trips that measured it.",
        );
        await app.expectText(
          "home-habit-cornering",
          "Calm cornering: good on 3 and dangerous on 0 of 3 trips that measured it.",
        );
      },
    },
  ],
} satisfies Scenario;
