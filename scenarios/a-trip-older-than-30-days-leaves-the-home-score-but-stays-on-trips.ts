import { replayDrive } from "../scripts/replay-drive.ts";
import type { Scenario } from "../scripts/scenario.ts";

/**
 * A Thursday 1 October 10:00 drive (97), then a Saturday 14 November 23:30 drive (87). The window
 * ends at the replay clock's now, a few minutes after the night drive, so it starts on 15 October
 * and the October trip is out: the score is the night drive's 87, not round((97 + 87) / 2) = 92,
 * and Awareness is round((50 + 100) / 2) = 75. Trips still lists both. The legacy habit trend
 * reads the newest seven trips whatever their age, so it still counts 2. Both drives replay with
 * no posted limits (`limits=none`), so speed control stays 100 in each.
 */
export default {
  description:
    "Drive on 1 October, then on 14 November at 23:30. Home's score is 87, Good, from the November trip alone, with 'Awareness is your weakest area at 75.', while Trips lists both trips, the October one with its own score 97. The habit panel still counts both trips, as the legacy app did.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A 1 October drive finishes",
      run: (app) => replayDrive(app, "2026-10-01T10:00", 1, "none"),
    },
    {
      name: "A 14 November 23:30 drive finishes",
      run: (app) => replayDrive(app, "2026-11-14T23:30", 2, "none"),
    },
    {
      name: "Trips lists both trips, the October one with its score 97",
      run: async (app) => {
        await app.expectText("trips-subtitle", "2 completed trips");
        await app.expectText("trips-row-0-score", "87");
        await app.expectText("trips-row-1-score", "97");
        await app.expectText("trips-row-1-facts", /^Oct 1(, 2026)? · 4 min · 2\.7 mi$/);
      },
    },
    {
      name: "Home's score is the November trip's alone",
      run: async (app) => {
        await app.press("home-tab");
        await app.waitForText("home-score-dial", "Safety score 87, Good");
        await app.expectText("home-score-summary", "Awareness is your weakest area at 75.");
        await app.expectText("home-metric-speed", "Speed 93");
        await app.expectText("home-metric-awareness", "Awareness 75");
      },
    },
    {
      name: "The habit panel still counts both trips",
      run: async (app) => {
        await app.scrollTo("home-habit-column-1");
        await app.expectText("home-habits-trip-count", "2 trips");
        await app.expectText("home-habit-column-0", "10/1: 1 of 4 habits good, 25 percent.");
        await app.expectText("home-habit-column-1", "11/14: 1 of 4 habits good, 25 percent.");
      },
    },
  ],
} satisfies Scenario;
