import { replayDrive } from "../scripts/replay-drive.ts";
import type { Scenario } from "../scripts/scenario.ts";

/**
 * The app follows the system appearance, and the trip map follows the app: OpenFreeMap's Dark
 * style in dark, Liberty in light, switching while the map is open. The legacy map ignored the
 * theme. Each step's screenshot shows the tiles, the title bar and the badges in that appearance.
 */
export default {
  description:
    "With the device dark, the trip map opens with the dark tile style and a dark title bar; switching the device to light turns the open map to the light style.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A replayed drive finishes as one trip",
      run: (app) => replayDrive(app, "2026-11-11T10:00", 1, "none"),
    },
    {
      name: "In dark the map opens with the dark style",
      run: async (app) => {
        await app.setAppearance("dark");
        await app.press("trips-row-0");
        await app.press("trip-view-map");
        await app.waitFor("trip-map-style-dark");
        await app.waitForText("trip-map-start", "Trip start");
        await app.expectText("trip-map-title", "Maple Street → Harbor Road");
        // Tiles draw from the network; this pause only gives the screenshot a chance to show them.
        await app.idle(3_000);
      },
    },
    {
      name: "In light the open map turns to the light style",
      run: async (app) => {
        await app.setAppearance("light");
        await app.waitFor("trip-map-style-light");
        await app.waitForText("trip-map-start", "Trip start");
        await app.expectAbsent("trip-map-style-dark");
        await app.idle(3_000);
      },
    },
  ],
} satisfies Scenario;
