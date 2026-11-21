import type { Scenario } from "../scripts/scenario.ts";

/** The stand-in radio is on but no adapter is in range (`central=nothing`). Its scan lasts 8 s at 1x. */
export default {
  description:
    "With no adapter in range, the pairing sheet shows 'Looking for WayCAN' while it scans, then 'No adapter found' and '0 found' with the scan stopped, and 'Troubleshoot pairing' opens 'Check the connection' with its three checks.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The sheet scans and finds nothing",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&central=nothing&pick=none",
        );
        await app.waitFor("live-connect");
        await app.press("live-connect");
        await app.waitForText("pairing-empty-title", "Looking for WayCAN");
        await app.expectText("pairing-scan-state", "Scanning");
        await app.waitForText("pairing-empty-title", "No adapter found", 20_000);
        await app.expectText("pairing-scan-state", "Scan stopped");
        await app.expectText("pairing-count", "0 found");
        await app.expectAbsent("pairing-error");
      },
    },
    {
      name: "Troubleshoot pairing opens the connection checks",
      run: async (app) => {
        await app.press("pairing-troubleshoot");
        await app.waitForText("troubleshooter-title", "Check the connection");
        await app.expectText(
          "troubleshooter-bluetooth",
          "01. Bluetooth access. Nearby devices allowed. Passed.",
        );
        await app.expectText(
          "troubleshooter-adapter",
          "02. WayCAN adapter. No active adapter. Not checked.",
        );
        await app.expectText(
          "troubleshooter-protocol",
          "03. Vehicle protocol. Not tested. Not checked.",
        );
      },
    },
    {
      name: "Closing the checks returns to the sheet",
      run: async (app) => {
        await app.press("troubleshooter-close");
        await app.waitForText("pairing-empty-title", "No adapter found");
        await app.expectAbsent("troubleshooter");
      },
    },
  ],
} satisfies Scenario;
