import type { Scenario } from "../scripts/scenario.ts";

/**
 * Settings is a route over the tabs, shown as the legacy overlay: a dimmed screen with a card in
 * the middle. "Done", a tap on the dim area outside the card, and Android back each close it and
 * leave Home showing. The overlay and "Done" carry the labels screen readers hear.
 */
export default {
  description:
    "Home's Settings button opens the Settings menu with Appearance and Speeding Threshold. 'Done' closes it, a tap on the dimmed area outside the card closes it, and Android back closes it, each time back to Home.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The Settings button opens the menu, and Done closes it",
      run: async (app) => {
        await app.expectText("home-settings", "Settings");
        await app.press("home-settings");
        await app.waitFor("settings-menu");
        await app.expectText("settings-appearance", "Appearance, System");
        await app.expectText("settings-threshold", "5");
        await app.expectText("settings-done", "Done");
        await app.press("settings-done");
        await app.waitFor("home-screen");
        await app.expectAbsent("settings-screen");
      },
    },
    {
      name: "A tap outside the card closes the menu",
      run: async (app) => {
        await app.press("home-settings");
        await app.waitFor("settings-menu");
        await app.expectText("settings-backdrop", "Close settings");
        await app.pressAbove("settings-menu");
        await app.waitFor("home-screen");
        await app.expectAbsent("settings-screen");
      },
    },
    {
      name: "Android back closes the menu",
      run: async (app) => {
        await app.press("home-settings");
        await app.waitFor("settings-menu");
        await app.back();
        await app.waitFor("home-screen");
        await app.expectAbsent("settings-screen");
        await app.expectVisible("home-settings");
      },
    },
  ],
} satisfies Scenario;
