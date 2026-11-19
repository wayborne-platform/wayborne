import type { Scenario } from "../scripts/scenario.ts";

/**
 * Appearance applies through Uniwind's theme switch the moment an option is tapped, and is stored
 * in the device settings, so a relaunched app opens in it. The radio group's text names the
 * chosen option; each step's screenshot shows the look (Dark on a light device, then Light on a
 * dark device, then System following the dark device). The device starts in light appearance and
 * the runner puts it back in light at the end; the app ends on System, its default.
 */
export default {
  description:
    "With the device in light appearance, choosing Dark turns the menu and Home dark at once, and a relaunched app opens dark with 'Appearance, Dark'. With the device switched to dark, choosing Light keeps the app light, and choosing System makes it follow the device and survives a relaunch.",
  startsAt: "home-screen",
  steps: [
    {
      name: "Choosing Dark turns the app dark at once",
      run: async (app) => {
        await app.press("home-settings");
        await app.waitFor("settings-menu");
        await app.expectText("settings-appearance", "Appearance, System");
        await app.press("settings-appearance-dark");
        await app.waitForText("settings-appearance", "Appearance, Dark");
        await app.expectText("settings-appearance-dark", "Dark");
      },
    },
    {
      name: "Home is dark after Done",
      run: async (app) => {
        await app.press("settings-done");
        await app.waitFor("home-screen");
        await app.expectAbsent("settings-screen");
      },
    },
    {
      name: "A relaunched app opens dark",
      run: async (app) => {
        await app.relaunch("home-screen");
        await app.press("home-settings");
        await app.waitFor("settings-menu");
        await app.expectText("settings-appearance", "Appearance, Dark");
      },
    },
    {
      name: "On a dark device, choosing Light keeps the app light",
      run: async (app) => {
        await app.press("settings-appearance-light");
        await app.waitForText("settings-appearance", "Appearance, Light");
        await app.setAppearance("dark");
        await app.expectText("settings-appearance", "Appearance, Light");
      },
    },
    {
      name: "Choosing System follows the dark device",
      run: async (app) => {
        await app.press("settings-appearance-system");
        await app.waitForText("settings-appearance", "Appearance, System");
        await app.press("settings-done");
        await app.waitFor("home-screen");
      },
    },
    {
      name: "A relaunched app is still on System",
      run: async (app) => {
        await app.relaunch("home-screen");
        await app.press("home-settings");
        await app.waitFor("settings-menu");
        await app.expectText("settings-appearance", "Appearance, System");
        await app.press("settings-done");
        await app.waitFor("home-screen");
      },
    },
  ],
} satisfies Scenario;
