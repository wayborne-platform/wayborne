import { replayDrive } from "../scripts/replay-drive.ts";
import type { Scenario } from "../scripts/scenario.ts";

/**
 * Home's links lead to what exists: a recent trip row opens that trip's screen (the legacy app
 * opened its map, which does not exist yet), and "All trips" and "Review habits by trip" open the
 * Trips tab. The drive replays with no posted limits (`limits=none`), so its score stays 97.
 */
export default {
  description:
    "After one drive, tapping the trip under Recent trips on Home opens its trip screen ('Trip score 97, Excellent'), closing it returns to Home, and 'All trips' and 'Review habits by trip' each open the Trips tab.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A replayed drive finishes as one trip",
      run: (app) => replayDrive(app, "2026-11-11T10:00", 1, "none"),
    },
    {
      name: "Tapping the recent trip opens its trip screen",
      run: async (app) => {
        await app.press("home-tab");
        await app.waitFor("home-screen");
        await app.scrollTo("home-recent-trip-0");
        await app.press("home-recent-trip-0");
        await app.waitForText("trip-score-dial", "Trip score 97, Excellent");
      },
    },
    {
      name: "Closing it returns to Home",
      run: async (app) => {
        await app.press("trip-close");
        await app.waitFor("home-recent-trip-0");
        await app.expectAbsent("trip-screen");
      },
    },
    {
      name: "All trips opens the Trips tab",
      run: async (app) => {
        await app.press("home-all-trips");
        await app.waitFor("trips-title");
        await app.expectText("trips-row-0-title", "Maple Street → Harbor Road");
      },
    },
    {
      name: "Review habits by trip opens the Trips tab",
      run: async (app) => {
        await app.press("home-tab");
        await app.waitFor("home-screen");
        await app.scrollTo("home-habits-review");
        await app.press("home-habits-review");
        await app.waitFor("trips-title");
      },
    },
  ],
} satisfies Scenario;
