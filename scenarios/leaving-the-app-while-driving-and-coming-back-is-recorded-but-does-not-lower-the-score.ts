import { replayDrive } from "../scripts/replay-drive.ts";
import type { Scenario } from "../scripts/scenario.ts";

/**
 * The 10:00 Wednesday commute with no posted limits and the `left-while-moving` lifecycle script:
 * the driver leaves the app at 40.5 s (72 km/h) and comes back at 125.5 s (40 km/h). Both are at
 * 10 mph or more with a speed reading under 60 s old, and 85 s apart, past the 30 s debounce, so
 * both are recorded, each at the fix of the reading before it. Neither is scored: leaving looks
 * the same as opening Maps. Awareness stays 100, the trip 97, and "Phone pickups" 0, but "Left the
 * app" reads 1, Focused driving turns dangerous on 2 app interactions, and the two events are
 * drawn, so the trip has 4. Every number matches the legacy code run on the same recorded data.
 */
export default {
  description:
    "Replay the 10:00 commute leaving the app at 72 km/h and coming back at 40 km/h: the trip still scores 97 with Awareness 100, but shows 4 events, 'Focused driving. 2 app interactions while driving.', 'Phone pickups 0' and 'Left the app 1'.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A drive left and returned to while moving finishes as one trip",
      run: (app) => replayDrive(app, "2026-11-11T10:00", 1, "none", "&phone=left-while-moving"),
    },
    {
      name: "The score is unchanged and the events count both",
      run: async (app) => {
        await app.waitForText("trips-row-0", "Open Maple Street → Harbor Road trip details", 5_000);
        await app.expectText("trips-row-0-score", "97");
        await app.expectText("trips-row-0-events", "4 safety events");
        await app.press("trips-row-0");
        await app.waitForText("trip-score-dial", "Trip score 97, Excellent");
        await app.expectText("trip-quick-stats-events", "Events 4");
        await app.expectText(
          "trip-factor-awareness",
          "Awareness score 100. Show score deductions.",
        );
      },
    },
    {
      name: "Focused driving counts both interactions",
      run: async (app) => {
        await app.scrollTo("trip-habit-cornering");
        await app.expectText(
          "trip-habit-focus",
          "Dangerous habits: Focused driving. 2 app interactions while driving.",
        );
      },
    },
    {
      name: "The stats show no pickup and one exit",
      run: async (app) => {
        await app.scrollTo("trip-stats-footnote");
        await app.expectText("trip-stats-phone-pickups", "Phone pickups 0");
        await app.expectText("trip-stats-left-the-app", "Left the app 1");
      },
    },
  ],
} satisfies Scenario;
