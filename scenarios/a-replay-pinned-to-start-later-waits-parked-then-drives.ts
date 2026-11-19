import type { Scenario } from "../scripts/scenario.ts";

/** Replay speed. */
const speed = 2;
/** How far ahead of the host's now the link pins drive second 0: about 20 drive seconds at 2x. */
const leadMs = 10_000;
/** Drive second 0 by the host's clock, set when the link opens. */
let clockFrom = 0;

/**
 * A pinned replay whose drive begins after the adapter connects. Before drive second 0 the virtual
 * car stands as at the first sample (0 km/h, 750 rpm), so the session stays connected and shows
 * it, then the drive plays on its timeline into plateau A (28 to 60 s: 45 mph).
 */
export default {
  description:
    "A dev link pins the synthetic commute to start 10 s from now at 2x. The adapter connects before the drive begins, Live shows 0 mph at 750 RPM while it waits, then the drive reaches 45 mph.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The adapter connects before the drive begins and shows the parked car",
      run: async (app) => {
        clockFrom = Date.now() + leadMs;
        await app.openLink(
          `wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=${speed}&start=0&clockFrom=${clockFrom}`,
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.waitForText("live-readout-rpm", "RPM 750");
        await app.expectText("live-readout-speed", "Speed 0 miles per hour");
        if (Date.now() > clockFrom - 2_000)
          throw new Error("The parked car was read too close to drive second 0 to prove anything.");
      },
    },
    {
      name: "The drive begins on its timeline and reaches plateau A",
      run: async (app) => {
        await app.waitForText("live-readout-speed", "Speed 45 miles per hour", 40_000);
        await app.expectText("live-connection", /^Connected\./);
      },
    },
  ],
} satisfies Scenario;
