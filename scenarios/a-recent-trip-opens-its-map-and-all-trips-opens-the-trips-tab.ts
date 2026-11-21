import { replayDrive } from "../scripts/replay-drive.ts";
import type { Scenario } from "../scripts/scenario.ts";

/**
 * Home's links: a recent trip row opens that trip's map, as the legacy row did, and Back returns
 * to Home; "All trips" and "Review habits by trip" open the Trips tab. The drive replays with no
 * posted limits (`limits=none`).
 */
export default {
  description:
    "After one drive, tapping the trip under Recent trips on Home ('Open Maple Street → Harbor Road trip map') opens its map titled 'Maple Street → Harbor Road', Back returns to Home, and 'All trips' and 'Review habits by trip' each open the Trips tab.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A replayed drive finishes as one trip",
      run: (app) => replayDrive(app, "2026-11-11T10:00", 1, "none"),
    },
    {
      name: "Tapping the recent trip opens its map",
      run: async (app) => {
        await app.press("home-tab");
        await app.waitFor("home-screen");
        await app.scrollTo("home-recent-trip-0");
        await app.expectText("home-recent-trip-0", "Open Maple Street → Harbor Road trip map");
        await app.press("home-recent-trip-0");
        await app.waitFor("trip-map-screen");
        await app.expectText("trip-map-title", "Maple Street → Harbor Road");
        await app.waitForText("trip-map-start", "Trip start");
        await app.expectAbsent("trip-screen");
      },
    },
    {
      name: "Back returns to Home",
      run: async (app) => {
        await app.press("trip-map-back");
        await app.waitFor("home-recent-trip-0");
        await app.expectAbsent("trip-map-screen");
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
