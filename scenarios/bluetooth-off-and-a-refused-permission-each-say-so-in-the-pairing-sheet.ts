import type { Scenario } from "../scripts/scenario.ts";

const link = (central: string) =>
  `wayborne-redo-dev://dev/scenario?drive=synthetic-commute&central=${central}&pick=none`;

/**
 * The stand-in radio reports Bluetooth off, then a refused permission. Each search stops before
 * scanning, and the sheet says why in the legacy app's words; the Android line names Nearby
 * devices. Live reads Disconnected either way, as the legacy app did.
 */
export default {
  description:
    "With Bluetooth off the pairing sheet shows 'No adapter found' and 'Bluetooth is turned off.'; with Bluetooth permission refused it shows 'Allow Nearby devices so Wayborne can find the WayCAN.' Live stays Disconnected in both.",
  startsAt: "home-screen",
  steps: [
    {
      name: "Bluetooth off",
      run: async (app) => {
        await app.openLink(link("bluetooth-off"));
        await app.waitFor("live-connect");
        await app.press("live-connect");
        await app.waitForText("pairing-error", "Bluetooth is turned off.");
        await app.expectText("pairing-empty-title", "No adapter found");
        await app.expectText("pairing-scan-state", "Scan stopped");
      },
    },
    {
      name: "Live reads Disconnected with Bluetooth off",
      run: async (app) => {
        await app.press("pairing-close");
        await app.waitForText(
          "live-connection",
          "Disconnected. Pair a WayCAN adapter to start live data and trip logging.",
        );
      },
    },
    {
      name: "Permission refused",
      run: async (app) => {
        await app.openLink(link("permission-refused"));
        await app.waitFor("live-connect");
        await app.press("live-connect");
        await app.waitForText(
          "pairing-error",
          "Allow Nearby devices so Wayborne can find the WayCAN.",
        );
        await app.expectText("pairing-empty-title", "No adapter found");
      },
    },
  ],
} satisfies Scenario;
