import type { Scenario } from "../scripts/scenario.ts";

/**
 * The replay's connection-drops fault takes the link down at drive second 45, inside plateau A,
 * 15 s after the drive starts at second 30 in real time, so 45 mph is on screen long enough for a
 * poll to read it.
 * The panel turns to the legacy app's state for a saved adapter that went out of reach.
 */
export default {
  description:
    "A replayed drive shows Connected at 45 mph, then the adapter's link drops mid-drive and the Live panel changes to 'Waiting for Replay WayCAN' with the legacy copy.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The drive is connected and reading",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=1&start=30&fault=connection-drops&faultAt=45",
        );
        await app.waitForText("live-readout-speed", "Speed 45 miles per hour", 15_000);
      },
    },
    {
      name: "The link drops and the panel shows the lost state",
      run: async (app) => {
        await app.waitForText(
          "live-connection",
          "Waiting for Replay WayCAN. Wayborne connects automatically when the adapter is powered on. Start the vehicle to begin.",
          30_000,
        );
      },
    },
  ],
} satisfies Scenario;
