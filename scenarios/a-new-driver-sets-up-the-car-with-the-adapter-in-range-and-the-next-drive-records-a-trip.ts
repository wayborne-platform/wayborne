import type { Scenario } from "../scripts/scenario.ts";

/**
 * The whole first run with the stand-in radio in place before onboarding is accepted (a link to
 * the tabs while onboarding shows lands back on it). Its adapter plays the synthetic commute at
 * 4x, so the 240 s drive takes a minute from the pairing and ends while the trip list is watched.
 * The replayed location is granted, so the permissions step already reads "Allowed".
 */
export default {
  description:
    "A new driver accepts onboarding and walks car setup: plugs in, finds and pairs the Replay WayCAN, scans '6 supported sensors found', sees location and motion allowed, sees 'You're connected' and finishes. Home no longer offers 'Set up your car', Live is connected, and the drive becomes one trip on Trips.",
  startsAt: "onboarding",
  firstRun: "shown",
  steps: [
    {
      name: "The stand-in radio is in place and onboarding is accepted",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=4&pick=none",
        );
        await app.waitFor("onboarding-accept");
        await app.press("onboarding-accept");
        await app.press("onboarding-continue");
        await app.waitForText("car-setup-progress", "Step 1 of 5: Connect");
      },
    },
    {
      name: "Connect shows the adapter and its tips",
      run: async (app) => {
        await app.expectText("car-setup-hero", "A blue WayCAN connector with a black OBD-II plug");
        await app.expectText("car-setup-next", "It's plugged in");
        await app.press("car-setup-next");
        await app.waitForText("car-setup-progress", "Step 2 of 5: Pair");
        await app.expectEnabled("car-setup-next", false);
      },
    },
    {
      name: "Pair finds the Replay WayCAN and connects it",
      run: async (app) => {
        await app.expectText("car-setup-find", "Find my WayCAN");
        await app.press("car-setup-find");
        await app.waitForText("car-setup-device-0-name", "Replay WayCAN");
        await app.waitForText("car-setup-find", "Search again");
        await app.press("car-setup-device-0-pair");
        await app.waitForText("car-setup-device-0-pair", "Connected", 15_000);
        await app.expectEnabled("car-setup-next", true);
      },
    },
    {
      name: "Scan finds the virtual car's six sensors",
      run: async (app) => {
        await app.press("car-setup-next");
        await app.waitForText("car-setup-progress", "Step 3 of 5: Scan");
        await app.expectEnabled("car-setup-next", false);
        await app.press("car-setup-scan");
        await app.waitForText(
          "car-setup-scan-result-text",
          "6 supported sensors found. Speed available · RPM available. Available readings vary by vehicle.",
          15_000,
        );
        await app.expectText("car-setup-scan", "Scan again");
      },
    },
    {
      name: "Permissions shows location and motion allowed",
      run: async (app) => {
        await app.press("car-setup-next");
        await app.waitForText("car-setup-progress", "Step 4 of 5: Permissions");
        await app.waitForText("car-setup-location-allow", "Allowed");
        await app.waitForText("car-setup-motion-allow", "Allowed");
        await app.expectText("car-setup-next", "Continue with these choices");
      },
    },
    {
      name: "Configure says connected and Finish setup opens Home",
      run: async (app) => {
        await app.press("car-setup-next");
        await app.waitForText("car-setup-progress", "Step 5 of 5: Configure");
        await app.expectText("car-setup-connection-text", /^You're connected\. Open Live/);
        await app.expectText("car-setup-tolerance-current", "Current tolerance: 5 mph");
        await app.press("car-setup-next");
        await app.waitFor("home-screen");
        await app.expectAbsent("car-setup");
        await app.expectAbsent("home-setup-your-car");
      },
    },
    {
      name: "Live is connected to the Replay WayCAN",
      run: async (app) => {
        await app.press("live-tab");
        await app.waitForText(
          "live-connection",
          /^Connected\. Receiving live OBD data from Replay WayCAN\./,
        );
      },
    },
    {
      name: "The drive becomes one trip",
      run: async (app) => {
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", "Maple Street → Harbor Road", 150_000);
        await app.expectText("trips-subtitle", "1 completed trip");
      },
    },
  ],
} satisfies Scenario;
