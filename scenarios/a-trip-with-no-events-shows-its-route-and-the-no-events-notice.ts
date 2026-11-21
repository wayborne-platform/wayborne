import type { Scenario } from "../scripts/scenario.ts";

/**
 * The 10:00 commute with no posted limits whose fixes stop at drive second 90
 * (`fault=location-stops&faultAt=60`), before the hard brake at 100 s and the hard acceleration at
 * 140 s. Those events have no position, so the trip has no combined marker: the map draws the
 * route and both ends and shows the legacy no-events notice under the title. The last located
 * sample is mid-route, which the replay geocoder cannot name, so the title is the start alone.
 */
export default {
  description:
    "A drive whose location stops before its events opens a map titled 'Maple Street' with the start and end badges, no pins, and the notice 'No safety events were found for this trip. The map shows where the drive started and ended.'",
  startsAt: "home-screen",
  steps: [
    {
      name: "A drive whose location stops early finishes as one trip",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=40&clockAt=2026-11-11T10:00&limits=none&fault=location-stops&faultAt=60",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.press("trips-tab");
        await app.waitForText("trips-row-0", "Open Maple Street trip details", 90_000);
      },
    },
    {
      name: "Its map shows the route, both ends and the notice",
      run: async (app) => {
        await app.press("trips-row-0");
        await app.press("trip-view-map");
        await app.waitForText("trip-map-start", "Trip start");
        await app.expectText("trip-map-end", "Trip end");
        await app.expectText("trip-map-title", "Maple Street");
        await app.expectText(
          "trip-map-notice",
          "No safety events were found for this trip. The map shows where the drive started and ended.",
        );
        await app.expectAbsent("trip-map-pin-0");
      },
    },
  ],
} satisfies Scenario;
