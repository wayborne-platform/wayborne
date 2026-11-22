import type { Scenario } from "../scripts/scenario.ts";

/**
 * A cleared app meets first run for real (`firstRun: "shown"`). Each document link's address is
 * read inside the app, from its accessible value. One tap checks that a link really leaves the
 * app, without reading the browser, whose own first-run screens the app does not control.
 */
export default {
  description:
    "A new install opens on 'Welcome to Wayborne' with the four consent lines. 'Continue' before ticking the box shows 'Please accept the Terms and Privacy Policy to continue.' and stays. The Terms and Privacy links go to https://example.com/terms and https://example.com/privacy; tapping one leaves for another app, and coming back finds onboarding with the box still ticked. 'Continue' then opens car setup at 'Step 1 of 5: Connect'.",
  startsAt: "onboarding",
  firstRun: "shown",
  steps: [
    {
      name: "Onboarding shows the welcome and the consent card",
      run: async (app) => {
        await app.expectText("onboarding-title", "Welcome to Wayborne");
        await app.expectText(
          "onboarding-consent-location",
          "Location: used to log trips, look up speed limits, and show route context.",
        );
        await app.expectText("onboarding-consent-motion", "Motion: used to detect turning events.");
        await app.expectText(
          "onboarding-consent-trip-logging",
          "Trip logging: stores driving events on this device.",
        );
        await app.expectText(
          "onboarding-consent-background-monitoring",
          "Background monitoring: may continue trip logging when enabled, even after the app is not open.",
        );
        await app.expectText("onboarding-continue", "Continue");
      },
    },
    {
      name: "Continue without accepting shows the hint and stays",
      run: async (app) => {
        await app.press("onboarding-continue");
        await app.waitForText(
          "onboarding-hint",
          "Please accept the Terms and Privacy Policy to continue.",
        );
        await app.expectVisible("onboarding");
        await app.expectAbsent("car-setup");
      },
    },
    {
      name: "The links go to the placeholder Terms and Privacy pages",
      run: async (app) => {
        await app.expectText("onboarding-terms", "Terms of Service");
        if (
          (await app.attribute("onboarding-terms", "contentDescription")) !==
          "https://example.com/terms"
        )
          throw new Error("The Terms of Service link should go to https://example.com/terms.");
        await app.expectText("onboarding-privacy", "Privacy Policy");
        if (
          (await app.attribute("onboarding-privacy", "contentDescription")) !==
          "https://example.com/privacy"
        )
          throw new Error("The Privacy Policy link should go to https://example.com/privacy.");
      },
    },
    {
      name: "Tapping Terms leaves the app and coming back keeps the box ticked",
      run: async (app) => {
        await app.press("onboarding-accept");
        await app.expectAbsent("onboarding-hint");
        if ((await app.attribute("onboarding-accept", "checked")) !== true)
          throw new Error("The box should be ticked before the link is tapped.");
        await app.press("onboarding-terms");
        await app.waitForOtherApp();
        await app.returnToApp();
        await app.waitFor("onboarding-accept");
        if ((await app.attribute("onboarding-accept", "checked")) !== true)
          throw new Error("The box should still be ticked after coming back.");
      },
    },
    {
      name: "Continue opens car setup",
      run: async (app) => {
        await app.press("onboarding-continue");
        await app.waitForText("car-setup-progress", "Step 1 of 5: Connect");
        await app.expectText("car-setup-title", "Plug in your WayCAN");
        await app.expectAbsent("onboarding");
      },
    },
  ],
} satisfies Scenario;
