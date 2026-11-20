import { replayDrive } from "../scripts/replay-drive.ts";
import type { Scenario } from "../scripts/scenario.ts";

/**
 * The 10:00 Wednesday commute (see a-finished-drive-shows-its-score-and-events-on-trips) is the
 * only trip, so Home's rolling score is that trip's: 97, Excellent. The groups are its groups
 * (Speed 93, the rest 100), all at or above 90, so no weakest area and no tip. The trip ran from
 * about drive second 1.6 to 238, and Home rounds minutes down: 3 min (Trips rounds to 4). Its
 * habits are 2 good of 5 (cornering is judged on every trip, as in the legacy app), and one trip is under the four the trend needs. The drive replays with
 * no posted limits (`limits=none`), so speed control stays 100; posted limits are covered by
 * a-drive-with-speeding-scores-lower-on-speed-and-lists-its-speeding.
 */
export default {
  description:
    "After one replayed drive on Wednesday at 10:00, Home shows 'Safety score 97, Excellent', 'No weak spots in your last trip.', tiles Speed 93, Smooth driving 100, Braking 100, Awareness 100, the trip under Recent trips as 'Maple Street → Harbor Road, Nov 11 · 3 min', and habits over 1 trip: building a baseline, 2 of 5 good, and each habit's bar.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A replayed drive finishes as one trip",
      run: (app) => replayDrive(app, "2026-11-11T10:00", 1, "none"),
    },
    {
      name: "Home shows the trip's score, no weak spot, and its four tiles",
      run: async (app) => {
        await app.press("home-tab");
        await app.waitForText("home-score-dial", "Safety score 97, Excellent");
        await app.expectText("home-score-summary", "No weak spots in your last trip.");
        await app.expectAbsent("home-score-tip");
        await app.expectText("home-metric-speed", "Speed 93");
        await app.expectText("home-metric-smoothDriving", "Smooth driving 100");
        await app.expectText("home-metric-braking", "Braking 100");
        await app.expectText("home-metric-awareness", "Awareness 100");
      },
    },
    {
      name: "Recent trips lists the one trip",
      run: async (app) => {
        await app.scrollTo("home-recent-trip-0");
        await app.expectText("home-recent-trip-0", "Open Maple Street → Harbor Road trip details");
        await app.expectText("home-recent-trip-0-title", "Maple Street → Harbor Road");
        await app.expectText("home-recent-trip-0-facts", /^Nov 11(, 2026)? · 3 min$/);
        await app.expectAbsent("home-recent-trip-1");
      },
    },
    {
      name: "Driving habits show the trip: building a baseline, 2 of 5 good",
      run: async (app) => {
        await app.scrollTo("home-habit-column-0");
        await app.expectText("home-habits-trip-count", "1 trip");
        await app.expectText(
          "home-habits-trend",
          "Building your baseline. 4 scored trips unlock a direction.",
        );
        await app.expectText("home-habit-column-0", "11/11: 2 of 5 habits good, 40 percent.");
        await app.expectAbsent("home-habit-column-1");
        await app.scrollTo("home-habits-review");
        await app.expectText(
          "home-habit-speed",
          "Speed control: good on 0 and dangerous on 1 of 1 trips that measured it.",
        );
        await app.expectText(
          "home-habit-acceleration",
          "Smooth acceleration: good on 0 and dangerous on 1 of 1 trips that measured it.",
        );
        await app.expectText(
          "home-habit-braking",
          "Gentle braking: good on 0 and dangerous on 1 of 1 trips that measured it.",
        );
        await app.expectText(
          "home-habit-focus",
          "Focused driving: good on 1 and dangerous on 0 of 1 trips that measured it.",
        );
        await app.expectText(
          "home-habit-cornering",
          "Calm cornering: good on 1 and dangerous on 0 of 1 trips that measured it.",
        );
      },
    },
  ],
} satisfies Scenario;
