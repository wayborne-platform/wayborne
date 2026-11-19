import type { Scenario } from "../scripts/scenario.ts";

const askingBody =
  "Location is off, so trips have no GPS route or location-based speed. Allow location while using the app to record them.";
const settingsBody =
  "Location is off, so trips have no GPS route or location-based speed. Allow location in phone Settings, then return to Live.";

/**
 * The real location path: no dev link, so Live reads the system's foreground location permission
 * through expo-location. Clearing the app's data resets the permission to not asked. A revoke
 * from outside the app (agent-device `settings permission deny`) leaves Android willing to ask
 * again, and kills the app; after it one refusal in the system dialog makes Android stop asking,
 * which is when the card switches to phone Settings. Granting there and coming back hides the card.
 */
export default {
  description:
    "Live asks for location while it has not been granted, and the card goes away once 'While using the app' is chosen. After the permission is revoked and the request refused, the card says location is still off, as an alert, and offers 'Open location settings', which opens the app's Settings page; allowing location there and returning hides the card.",
  startsAt: "home-screen",
  steps: [
    {
      name: "Not asked yet, Live asks for location",
      run: async (app) => {
        await app.press("live-tab");
        await app.waitForText("live-location-body", askingBody);
        await app.expectText("live-location-action", "Allow location");
        await app.expectAbsent("live-location-error");
      },
    },
    {
      name: "Allowing it while using the app hides the card",
      run: async (app) => {
        await app.press("live-location-action");
        await app.answerDialog("While using the app");
        await app.waitFor("live-connection");
        await app.expectAbsent("live-location");
      },
    },
    {
      name: "Revoked from outside the app, Live asks again",
      run: async (app) => {
        await app.setPermission("deny", "location");
        await app.relaunch("home-screen");
        await app.press("live-tab");
        await app.waitForText("live-location-body", askingBody);
        await app.expectText("live-location-action", "Allow location");
      },
    },
    {
      name: "Refused, the card says location is still off and points to Settings",
      run: async (app) => {
        await app.press("live-location-action");
        await app.answerDialog("Don’t allow");
        await app.waitForText(
          "live-location-error",
          "Location is still off. You can keep using Live without GPS routes.",
        );
        await app.waitForText("live-location-body", settingsBody);
        await app.expectText("live-location-action", "Open location settings");
      },
    },
    {
      name: "The settings action opens the app's Settings page",
      run: async (app) => {
        await app.press("live-location-action");
        // Nothing in the app marks Settings coming up; give the system a moment to switch apps.
        await app.idle(2_000);
        await app.expectAbsent("live-screen");
      },
    },
    {
      name: "Allowed in Settings, Live no longer shows the card on return",
      run: async (app) => {
        await app.setPermission("grant", "location");
        await app.back();
        await app.waitFor("live-connection");
        await app.expectAbsent("live-location");
      },
    },
  ],
} satisfies Scenario;
