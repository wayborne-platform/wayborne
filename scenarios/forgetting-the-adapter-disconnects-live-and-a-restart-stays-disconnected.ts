import type { Scenario } from "../scripts/scenario.ts";

/** A replay whose adapter goes out of reach for good at drive second 34, 2 s after it connects at 2x. */
const goneLink =
  "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=2&start=30&fault=connection-drops&faultAt=34";
/** The stand-in radio with its adapter in range and nothing picked. */
const presentLink = "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=2&pick=none";

/**
 * Forget lives in the troubleshooter, behind "Adapter setup", which Live offers while no data
 * flows, as in the legacy app. After forgetting, a restart and the stand-in radio with its
 * adapter in range still leave Live disconnected: nothing is saved to reach for.
 */
export default {
  description:
    "A saved adapter goes out of reach; 'Adapter setup', 'Troubleshoot pairing' and 'Forget saved adapter' return Live to Disconnected with 'Connect adapter'. After a restart, and with the adapter back in range, Live stays Disconnected.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A saved adapter goes out of reach",
      run: async (app) => {
        await app.openLink(goneLink);
        await app.waitForText("live-connection", /^Waiting for Replay WiCAN\./, 20_000);
      },
    },
    {
      name: "Forget saved adapter in the troubleshooter",
      run: async (app) => {
        await app.press("live-connect");
        await app.waitFor("pairing-title");
        await app.press("pairing-troubleshoot");
        await app.waitFor("troubleshooter-forget");
        await app.press("troubleshooter-forget");
        await app.waitFor("pairing-title");
        await app.expectAbsent("troubleshooter");
        await app.press("pairing-close");
      },
    },
    {
      name: "Live is disconnected",
      run: async (app) => {
        await app.waitForText(
          "live-connection",
          "Disconnected. Pair a WiCAN adapter to start live data and trip logging.",
        );
        await app.expectText("live-connect", "Connect adapter");
        await app.expectAbsent("live-retry");
      },
    },
    {
      name: "After a restart, with the adapter in range, nothing reconnects",
      run: async (app) => {
        await app.relaunch("home-screen");
        await app.openLink(presentLink);
        await app.waitFor("live-connection");
        await app.idle(8_000);
        await app.expectText(
          "live-connection",
          "Disconnected. Pair a WiCAN adapter to start live data and trip logging.",
        );
        await app.expectText("live-connect", "Connect adapter");
      },
    },
  ],
} satisfies Scenario;
