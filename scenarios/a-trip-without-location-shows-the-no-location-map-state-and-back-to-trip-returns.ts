import type { Scenario } from "../scripts/scenario.ts";

/**
 * The 10:00 commute with `location=none`: no sample has a position, so the map has nothing to
 * draw and shows the legacy no-location state: the trip's title, the legacy message and an
 * outlined "Back to trip", which returns to the trip screen.
 */
export default {
  description:
    "A drive without location opens a map that shows 'Unknown route' and 'This trip does not have saved route points. Choose another trip, or complete a new Live drive with location enabled.', and 'Back to trip' returns to its trip screen.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A drive without location finishes as one trip",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=40&clockAt=2026-11-11T10:00&location=none",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.press("trips-tab");
        await app.waitForText("trips-row-0", "Open Unknown route trip details", 90_000);
      },
    },
    {
      name: "Its map shows the no-location state",
      run: async (app) => {
        await app.press("trips-row-0");
        await app.press("trip-view-map");
        await app.waitFor("trip-map-no-location");
        await app.expectText("trip-map-no-location-title", "Unknown route");
        await app.expectText(
          "trip-map-no-location-message",
          "This trip does not have saved route points. Choose another trip, or complete a new Live drive with location enabled.",
        );
        await app.expectText("trip-map-back-to-trip", "Back to trip");
        await app.expectAbsent("trip-map-screen");
      },
    },
    {
      name: "Back to trip returns to the trip screen",
      run: async (app) => {
        await app.press("trip-map-back-to-trip");
        await app.waitFor("trip-view-map");
        await app.expectAbsent("trip-map-no-location");
        await app.expectText("trip-title", "Unknown route");
      },
    },
  ],
} satisfies Scenario;
