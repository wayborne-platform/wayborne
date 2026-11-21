import { replayDrive } from "../scripts/replay-drive.ts";
import type { Scenario } from "../scripts/scenario.ts";

/**
 * The 10:00 Wednesday commute with no posted limits and the fixture's motion timeline
 * (`motion=drive`): the phone crosses the unsafe-turning threshold at 10 s on the pull-away and
 * twice on the stop, at 205 and 205.8 s, about 6 m apart. The 10 Hz check writes one record per
 * crossing, three in all; each is placed on the located sample nearest in time, and the two on
 * the stop cluster within 30 ft into one turn. So the trip has 2 unsafe turns and 4 events (the
 * hard brake, the hard acceleration and the two turns). Turning never enters the score: still 97.
 * Habits gain "Calm cornering" as dangerous. Every number matches the legacy code run on the
 * same recorded samples and records.
 */
export default {
  description:
    "Replay the 10:00 commute with the fixture's motion: the trip still scores 97 but shows 4 events, and its habits list 'Calm cornering. 2 unsafe turns detected.' as dangerous, 1 good and 4 dangerous at 20 percent.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A drive with hard cornering finishes as one trip",
      run: (app) => replayDrive(app, "2026-11-11T10:00", 1, "none", "&motion=drive"),
    },
    {
      name: "Trips counts the two turns among its events",
      run: async (app) => {
        await app.waitForText("trips-row-0", "Open Maple Street → Harbor Road trip details", 5_000);
        await app.expectText("trips-row-0-score", "97");
        await app.expectText("trips-row-0-events", "4 safety events");
      },
    },
    {
      name: "The trip screen shows the events and the cornering habit",
      run: async (app) => {
        await app.press("trips-row-0");
        await app.waitForText("trip-score-dial", "Trip score 97, Excellent");
        await app.expectText("trip-quick-stats-events", "Events 4");
        await app.expectText(
          "trip-factor-awareness",
          "Awareness score 100. Show score deductions.",
        );
        await app.scrollTo("trip-habit-cornering");
        await app.expectText(
          "trip-habits-summary",
          "1 good and 4 dangerous habits, 20 percent of the 5 habits measured on this trip were good.",
        );
        await app.expectText(
          "trip-habit-cornering",
          "Dangerous habits: Calm cornering. 2 unsafe turns detected.",
        );
        await app.expectText(
          "trip-habit-focus",
          "Good habits: Focused driving. No app use recorded while driving.",
        );
      },
    },
    {
      name: "Home's habits count the trip's cornering",
      run: async (app) => {
        await app.press("trip-close");
        await app.press("home-tab");
        await app.waitFor("home-screen");
        await app.scrollTo("home-habits-review");
        await app.expectText(
          "home-habit-cornering",
          "Calm cornering: good on 0 and dangerous on 1 of 1 trips that measured it.",
        );
      },
    },
  ],
} satisfies Scenario;
