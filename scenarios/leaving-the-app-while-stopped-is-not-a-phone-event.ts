import { replayDrive } from "../scripts/replay-drive.ts";
import type { Scenario } from "../scripts/scenario.ts";

/**
 * The 10:00 Wednesday commute with no posted limits and the `left-while-stopped` lifecycle
 * script: the driver leaves the app at 225.5 s and comes back at 232.5 s, both while the car
 * idles at 0 km/h. The newest speed reading is under 60 s old and under 10 mph, so neither is a
 * phone event and nothing is recorded: the trip reads exactly as a drive with no lifecycle change
 * (97, 2 events, Focused driving good, "Phone pickups 0", "Left the app 0"). Every number matches
 * the legacy code run on the same recorded data.
 */
export default {
  description:
    "Replay the 10:00 commute leaving the app and coming back while the car is stopped: the trip shows 97, 2 events, 'Focused driving. No app use recorded while driving.', 'Phone pickups 0' and 'Left the app 0'.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A drive left while stopped finishes as one trip",
      run: (app) => replayDrive(app, "2026-11-11T10:00", 1, "none", "&phone=left-while-stopped"),
    },
    {
      name: "Nothing was recorded",
      run: async (app) => {
        await app.waitForText("trips-row-0", "Open Maple Street → Harbor Road trip details", 5_000);
        await app.expectText("trips-row-0-events", "2 safety events");
        await app.press("trips-row-0");
        await app.waitForText("trip-score-dial", "Trip score 97, Excellent");
        await app.expectText("trip-quick-stats-events", "Events 2");
        await app.expectText(
          "trip-factor-awareness",
          "Awareness score 100. Show score deductions.",
        );
        await app.scrollTo("trip-habit-cornering");
        await app.expectText(
          "trip-habit-focus",
          "Good habits: Focused driving. No app use recorded while driving.",
        );
        await app.scrollTo("trip-stats-footnote");
        await app.expectText("trip-stats-phone-pickups", "Phone pickups 0");
        await app.expectText("trip-stats-left-the-app", "Left the app 0");
      },
    },
  ],
} satisfies Scenario;
