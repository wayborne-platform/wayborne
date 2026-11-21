import type { Scenario } from "../scripts/scenario.ts";

/**
 * A replayed drive reaches the Live tab through the real protocol code. The link starts the
 * synthetic commute at second 30, inside plateau A (28 to 60 s: 72 km/h, 2000 rpm, throttle byte 51),
 * which the screen shows as 45 mph, 2000 and 20.0%. It replays with no posted limits
 * (`limits=none`), so the limit cell shows the legacy "--"; live-shows-the-posted-limit-and-how-
 * far-over-it-the-drive-is covers a known limit.
 */
export default {
  description:
    "A dev link replays the synthetic commute through a virtual WayCAN. Live shows Connected, then the plateau's exact readouts: 45 mph, 2000 RPM, 20.0% throttle, no speed limit, and the speed chart.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The dev link opens Live and the adapter connects",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&start=30&limits=none",
        );
        await app.waitFor("live-screen");
        await app.waitForText(
          "live-connection",
          /^Connected\. Receiving live OBD data from Replay WayCAN\. Last update: .+\.$/,
          15_000,
        );
      },
    },
    {
      name: "The readouts show the plateau's speed, RPM and throttle",
      run: async (app) => {
        await app.waitForText("live-readout-speed", "Speed 45 miles per hour");
        await app.expectText("live-readout-rpm", "RPM 2000");
        await app.expectText("live-readout-throttle", "Throttle 20.0 percent");
        await app.expectText("live-readout-limit", "Speed limit --");
      },
    },
    {
      name: "The speed chart shows the current speed",
      run: async (app) => {
        await app.expectText("live-speed-chart", "Speed history. Current speed 45 miles per hour.");
      },
    },
  ],
} satisfies Scenario;
