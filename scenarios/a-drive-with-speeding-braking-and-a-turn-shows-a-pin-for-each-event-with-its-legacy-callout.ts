import { replayDrive } from "../scripts/replay-drive.ts";
import type { Driver, Scenario } from "../scripts/scenario.ts";

/**
 * The 10:00 commute with the fixture's posted limits and motion has 11 combined markers, in the
 * legacy order: 7 speeding (each 3 clustered speeding pins on plateau B or the merge), 1 harsh
 * acceleration (3 pins at 140 to 142 s), 1 harsh braking (the brake at 100 s), and 2 unsafe turns
 * (the pull-away at 10 s and the stop at 205 s). Every pin sits on its recorded position; pin
 * snapping to roads is not ported. The expected lines are the legacy MapsScreen callout run on
 * the same samples through the legacy combinedEventService, which gives the same 11 markers with
 * the same values. The speeding pins overlap at this zoom, each drawn over the one before, so
 * only the first, whose centre is clear, is tapped.
 */

/** The callout each tapped pin shows, read as one label. */
const callouts = {
  0: "Speeding Details. Speed: 55 mph | Limit: 50 mph. Over by: 5 mph. Speed: 57 mph | Limit: 50 mph. Over by: 7 mph. Speed: 58 mph | Limit: 50 mph. Over by: 8 mph",
  7: "Harsh Acceleration. Acceleration: 8.1 mph/s. Speed: 33 mph. 2.1 mph/s over recommended. Acceleration: 8.7 mph/s. Speed: 42 mph. 2.7 mph/s over recommended. Acceleration: 8.1 mph/s. Speed: 50 mph. 2.1 mph/s over recommended",
  8: "Harsh Braking. Braking: 9.3 mph/s. Speed: 53 mph. 1.3 mph/s over recommended",
  9: "Unsafe Turning. Max G-Force: 4.62g. Severity: HIGH. Speed: 4 mph. 0.62g over 4g threshold",
  10: "Unsafe Turning. Max G-Force: 5.18g. Severity: HIGH. Speed: 16 mph. 1.18g over 4g threshold",
} as const;

/** Taps a pin, checks its callout, and taps it again to close it. */
async function checkCallout(app: Driver, index: keyof typeof callouts) {
  const pin = `trip-map-pin-${index}`;
  await app.press(pin);
  await app.waitForText(`${pin}-callout`, callouts[index]);
  await app.press(pin);
  await app.waitFor(pin);
  await app.expectAbsent(`${pin}-callout`);
}

export default {
  description:
    "After the 10:00 commute with limits and motion, its map shows 11 pins: 7 'Speeding Details', 'Harsh Acceleration', 'Harsh Braking' and 2 'Unsafe Turning'. Tapping a pin shows the legacy lines, such as 'Braking: 9.3 mph/s', 'Speed: 53 mph' and '1.3 mph/s over recommended', and 'Max G-Force: 5.18g', 'Severity: HIGH', 'Speed: 16 mph' and '1.18g over 4g threshold'. The map shows no notice.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A drive with limits and motion finishes as one trip",
      run: (app) => replayDrive(app, "2026-11-11T10:00", 1, "route", "&motion=drive"),
    },
    {
      name: "Its map shows one pin per combined marker",
      run: async (app) => {
        await app.press("trips-row-0");
        await app.waitForText("trip-quick-stats-events", "Events 11");
        await app.press("trip-view-map");
        await app.waitForText("trip-map-start", "Trip start");
        for (const index of [0, 1, 2, 3, 4, 5, 6])
          await app.expectText(`trip-map-pin-${index}`, "Speeding Details");
        await app.expectText("trip-map-pin-7", "Harsh Acceleration");
        await app.expectText("trip-map-pin-8", "Harsh Braking");
        await app.expectText("trip-map-pin-9", "Unsafe Turning");
        await app.expectText("trip-map-pin-10", "Unsafe Turning");
        await app.expectAbsent("trip-map-pin-11");
        await app.expectAbsent("trip-map-notice");
      },
    },
    {
      name: "Each pin's callout gives the legacy lines",
      run: async (app) => {
        for (const index of [0, 8, 7, 9, 10] as const) await checkCallout(app, index);
      },
    },
  ],
} satisfies Scenario;
