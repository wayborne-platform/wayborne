import type { Scenario } from "../scripts/scenario.ts";

/** Replay speed, and the drive second at `clockFrom`, as in the restart scenario. */
const speed = 5;
const start = 8;
let clockFrom = 0;
/**
 * The same drive before and after the restart, pinned to one timeline. The first link picks the
 * adapter as a driver would, which saves it. The second only puts the stand-in radio back
 * (`pick=none`): whatever connects then is the session reaching for its saved adapter.
 */
const link = (pick: string) =>
  `wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=${speed}&start=${start}&clockFrom=${clockFrom}&pick=${pick}`;

/**
 * After the relaunch the real radio is in place, the emulator app has no Nearby devices
 * permission, and the session reports Bluetooth unavailable, which Live shows as Disconnected,
 * with "Adapter setup" because an adapter is saved. Once the stand-in radio is back, the session
 * connects the saved adapter with no sheet and no tap.
 */
export default {
  description:
    "Pick the Replay WayCAN once, restart the app, and Live remembers it ('Adapter setup' and 'Retry now'). With the stand-in radio back and no adapter picked, Live connects to the saved adapter by itself and no sheet opens.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The driver's pick connects and saves the adapter",
      run: async (app) => {
        clockFrom = Date.now();
        await app.openLink(link("adapter"));
        await app.waitForText("live-connection", /^Connected\./, 15_000);
      },
    },
    {
      name: "After a restart Live remembers the adapter",
      run: async (app) => {
        await app.relaunch("home-screen");
        await app.press("live-tab");
        await app.waitForText("live-connect", "Adapter setup");
        await app.expectVisible("live-retry");
      },
    },
    {
      name: "With the radio back it connects by itself, with no sheet",
      run: async (app) => {
        await app.openLink(link("none"));
        await app.waitForText(
          "live-connection",
          /^Connected\. Receiving live OBD data from Replay WayCAN\./,
          15_000,
        );
        await app.expectAbsent("pairing");
      },
    },
  ],
} satisfies Scenario;
