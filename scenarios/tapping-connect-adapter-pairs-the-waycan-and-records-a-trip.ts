import type { Scenario } from "../scripts/scenario.ts";

/**
 * The dev link only puts the stand-in radio in place (`pick=none`): nothing connects until the
 * driver chooses. Its one adapter plays the synthetic commute at 40x, so the trip is done in
 * about 6 s once connected, and the stand-in's scan (8 s on the replay clock) is over in a blink.
 * The "Connected!" banner shows for about 2 s, so it is waited for right after the tap.
 */
export default {
  description:
    "With the stand-in radio in place, Live's 'Connect adapter' opens 'Nearby adapters', the Replay WayCAN appears, choosing it closes the sheet and shows the 'Connected!' banner, Live reads live speed, and Trips shows the finished drive as one trip.",
  startsAt: "home-screen",
  steps: [
    {
      name: "Live offers Connect adapter and the third setup step",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=40&pick=none",
        );
        await app.waitForText(
          "live-connection",
          "Disconnected. Pair a WayCAN adapter to start live data and trip logging.",
        );
        await app.expectText("live-connect", "Connect adapter");
        await app.expectAbsent("live-retry");
        await app.expectText(
          "live-setup-step-3",
          "Step 3. Tap Connect adapter and choose it from the list.",
        );
      },
    },
    {
      name: "Connect adapter opens the sheet and the adapter appears",
      run: async (app) => {
        await app.press("live-connect");
        await app.waitFor("pairing-title");
        await app.waitForText("pairing-adapter-0", "Connect to Replay WayCAN");
        await app.expectText("pairing-count", "1 found");
      },
    },
    {
      name: "Choosing it connects and the banner shows",
      run: async (app) => {
        await app.press("pairing-adapter-0");
        await app.waitFor("connected-banner", 15_000);
        await app.expectText("connected-banner", "Connected!");
      },
    },
    {
      name: "Live reads live values with the sheet closed",
      run: async (app) => {
        await app.expectAbsent("pairing");
        await app.waitForText(
          "live-connection",
          /^Connected\. Receiving live OBD data from Replay WayCAN\./,
        );
        await app.waitForText("live-readout-speed", /^Speed \d+ miles per hour$/);
        await app.expectAbsent("live-connect");
      },
    },
    {
      name: "Trips shows the drive as one trip",
      run: async (app) => {
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", "Maple Street → Harbor Road", 90_000);
        await app.expectText("trips-subtitle", "1 completed trip");
        await app.expectAbsent("trips-row-1");
      },
    },
  ],
} satisfies Scenario;
