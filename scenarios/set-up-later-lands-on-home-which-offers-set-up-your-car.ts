import type { Scenario } from "../scripts/scenario.ts";

/** A new install accepts onboarding, then leaves car setup on its first step. */
export default {
  description:
    "'Set up later' on car setup's first step lands on Home, which offers 'Set up your car'; it reopens the wizard at 'Step 1 of 5: Connect', back returns to Home, and after a restart the app opens on Home, not the wizard.",
  startsAt: "onboarding",
  firstRun: "shown",
  steps: [
    {
      name: "Onboarding leads to car setup",
      run: async (app) => {
        await app.press("onboarding-accept");
        await app.press("onboarding-continue");
        await app.waitForText("car-setup-progress", "Step 1 of 5: Connect");
      },
    },
    {
      name: "Set up later lands on Home with Set up your car",
      run: async (app) => {
        await app.press("car-setup-later");
        await app.waitFor("home-screen");
        await app.expectAbsent("car-setup");
        await app.waitForText("home-setup-your-car", "Set up your car");
      },
    },
    {
      name: "Set up your car reopens the wizard and back returns",
      run: async (app) => {
        await app.press("home-setup-your-car");
        await app.waitForText("car-setup-progress", "Step 1 of 5: Connect");
        await app.back();
        await app.waitFor("home-screen");
        await app.expectAbsent("car-setup");
      },
    },
    {
      name: "A restart opens Home",
      run: async (app) => {
        await app.relaunch("home-screen");
        await app.expectAbsent("car-setup");
        await app.expectAbsent("onboarding");
      },
    },
  ],
} satisfies Scenario;
