import { replayDrive } from "../scripts/replay-drive.ts";
import type { Scenario } from "../scripts/scenario.ts";

/**
 * The 10:00 commute with no posted limits and the `opened-at-the-brake` script: the app opens
 * cold during the hard brake, so the phone-handling event lands on the brake's spot.
 * The legacy 100 ft merge puts the two on one combined marker, drawn purple because app use leads
 * (combinedEventService.ts getPrimaryEvent). Its callout is "Multiple Events" with the count, then
 * each kind under its emoji header, app use first; a screen reader hears the plain words instead
 * of the emoji. The hard acceleration keeps its own pin.
 */
export default {
  description:
    "After the 10:00 commute with the app opened during the hard brake, the map shows 2 pins: 'Harsh Acceleration' and one combined 'Multiple Events, 2 events at this location' pin whose callout lists 'App Use' with 'Opened Wayborne while driving', then 'Braking' with 'Braking: 9.3 mph/s', 'Speed: 53 mph' and '1.3 mph/s over recommended'.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A drive with the app opened at the brake finishes as one trip",
      run: (app) => replayDrive(app, "2026-11-11T10:00", 1, "none", "&phone=opened-at-the-brake"),
    },
    {
      name: "Its map shows one combined pin at the brake",
      run: async (app) => {
        await app.press("trips-row-0");
        await app.press("trip-view-map");
        await app.waitForText("trip-map-start", "Trip start");
        await app.expectText("trip-map-pin-0", "Harsh Acceleration");
        await app.expectText("trip-map-pin-1", "Multiple Events. 2 events at this location");
        await app.expectAbsent("trip-map-pin-2");
      },
    },
    {
      name: "The combined callout lists both events",
      run: async (app) => {
        await app.press("trip-map-pin-1");
        await app.waitForText(
          "trip-map-pin-1-callout",
          "Multiple Events. 2 events at this location. App Use. Opened Wayborne while driving. Braking. Braking: 9.3 mph/s. Speed: 53 mph. 1.3 mph/s over recommended",
        );
      },
    },
  ],
} satisfies Scenario;
