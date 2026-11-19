import type { Scenario } from "../scripts/scenario.ts";

/**
 * The real Bluetooth central, with no dev link. Clearing the app's data resets the Nearby devices
 * permission, so "Connect adapter" shows Android's request. Allowing it starts a real 8 s scan
 * through react-native-ble-manager, filtered to the WiCAN service; the emulator's virtual radio
 * has no WiCAN, so the scan ends with nothing found. Leaves the emulator's Bluetooth as it was.
 */
export default {
  description:
    "On the real radio, 'Connect adapter' asks for Nearby devices; allowing it starts a real Bluetooth scan ('Scanning', 'Looking for WiCAN'), which ends with 'No adapter found' and no error, as no WiCAN is in range of the emulator.",
  startsAt: "home-screen",
  steps: [
    {
      name: "Connect adapter asks for Nearby devices",
      run: async (app) => {
        await app.press("live-tab");
        await app.waitFor("live-connect");
        await app.press("live-connect");
        await app.answerDialog("Allow");
      },
    },
    {
      name: "Allowing it starts a real scan",
      run: async (app) => {
        await app.waitForText("pairing-scan-state", "Scanning");
        await app.expectText("pairing-empty-title", "Looking for WiCAN");
      },
    },
    {
      name: "With no adapter in range the sheet ends in none found",
      run: async (app) => {
        await app.waitForText("pairing-empty-title", "No adapter found", 20_000);
        await app.expectText("pairing-scan-state", "Scan stopped");
        await app.expectText("pairing-count", "0 found");
        await app.expectAbsent("pairing-error");
      },
    },
  ],
} satisfies Scenario;
