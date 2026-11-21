import { replayDrive } from "../scripts/replay-drive.ts";
import type { Scenario } from "../scripts/scenario.ts";

/**
 * "View on map" on the trip screen opens the trip map above it. The replay snaps the route to the
 * fixture's own route, so the map draws a snapped route without the network and the attribution
 * chip adds the routing credit. The start badge sits on Maple Street at 10:00 and the end badge on
 * Harbor Road. The map is a screen on the stack, so Back and Android back both return to the trip
 * screen, a deliberate change from the legacy map, which returned to the list. Nothing here waits
 * for tiles: every check reads an overlay or a marker, which exist whether tiles drew or not.
 */
export default {
  description:
    "After the 10:00 commute, 'View on map' on its trip screen opens the map titled 'Maple Street → Harbor Road' with the start and end badges ('Trip start. Maple Street. Nov 11, 10:00 AM' when tapped), the tile credit and the OSRM routing credit. Back returns to the trip screen, and so does Android back.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A replayed drive finishes as one trip",
      run: (app) => replayDrive(app, "2026-11-11T10:00", 1, "none"),
    },
    {
      name: "View on map opens the trip map with its title, ends and credits",
      run: async (app) => {
        await app.press("trips-row-0");
        await app.waitForText("trip-score-dial", "Trip score 97, Excellent");
        await app.press("trip-view-map");
        await app.waitFor("trip-map-screen");
        await app.expectText("trip-map-title", "Maple Street → Harbor Road");
        // Badges and pins join the map once the native map view is ready, a moment after the screen.
        await app.waitForText("trip-map-start", "Trip start");
        await app.expectText("trip-map-end", "Trip end");
        await app.expectAbsent("trip-map-notice");
        await app.expectText(
          "trip-map-attribution-tiles",
          "OpenFreeMap © OpenMapTiles Data from OpenStreetMap",
        );
        await app.waitForText(
          "trip-map-attribution-routing",
          "Routing by OSRM · Map data © OpenStreetMap contributors, ODbL",
        );
      },
    },
    {
      name: "Tapping a badge shows its callout",
      run: async (app) => {
        await app.press("trip-map-start");
        await app.waitForText(
          "trip-map-start-callout",
          /^Trip start\. Maple Street\. Nov 11, 10:00\sAM$/,
        );
        await app.press("trip-map-end");
        await app.waitForText(
          "trip-map-end-callout",
          /^Trip end\. Harbor Road\. Nov 11, 10:0\d\sAM$/,
        );
        await app.expectAbsent("trip-map-start-callout");
      },
    },
    {
      name: "Back returns to the trip screen",
      run: async (app) => {
        await app.press("trip-map-back");
        await app.waitFor("trip-view-map");
        await app.expectAbsent("trip-map-screen");
        await app.expectText("trip-title", "Maple Street → Harbor Road");
      },
    },
    {
      name: "Android back returns to the trip screen too",
      run: async (app) => {
        await app.press("trip-view-map");
        await app.waitFor("trip-map-screen");
        await app.back();
        await app.waitFor("trip-view-map");
        await app.expectAbsent("trip-map-screen");
      },
    },
  ],
} satisfies Scenario;
