import type { Scenario } from "../scripts/scenario.ts";

/**
 * The legacy app polled the dongle from the Live screen, so nothing was read while another tab
 * showed. Here the session polls on its own. The drive starts at second 30 in plateau A (45 mph)
 * at 2x, the driver spends 22 seconds (44 drive seconds, plus the taps around them, about 54 in
 * all) on Home while the drive moves into plateau B (70 to 100 s: 100 km/h, 2500 rpm, throttle
 * byte 64), and Live shows plateau B the moment it is back. At 2x each plateau is on screen for
 * over 13 s, so neither read depends on catching a short window.
 */
export default {
  description:
    "Start a replayed drive on Live at 45 mph, switch to Home while the drive moves on, switch back, and Live already shows the later plateau: 62 mph, 2500 RPM, 25.1% throttle.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The drive starts on Live at plateau A",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=2&start=30",
        );
        await app.waitForText("live-readout-speed", "Speed 45 miles per hour", 15_000);
      },
    },
    {
      name: "Home shows while the drive moves on",
      run: async (app) => {
        await app.press("home-tab");
        await app.waitFor("home-score-dial");
        await app.idle(22_000);
        await app.expectVisible("home-score-dial");
      },
    },
    {
      name: "Back on Live, the readouts already show plateau B",
      run: async (app) => {
        await app.press("live-tab");
        // Read at once, without waiting: a reading that only resumed on return would still say 45 mph.
        await app.expectText("live-readout-speed", "Speed 62 miles per hour");
        await app.expectText("live-readout-rpm", "RPM 2500");
        await app.expectText("live-readout-throttle", "Throttle 25.1 percent");
      },
    },
  ],
} satisfies Scenario;
