import type { Driver, Scenario } from "../scripts/scenario.ts";

/**
 * Chrome on a fresh emulator opens on its own welcome screens before the page. Each is tapped
 * away when it shows; when it does not, the short wait simply runs out.
 */
async function passChromeWelcome(app: Driver) {
  for (const label of ["Use without an account", "No thanks"])
    await app.pressText(label, 4_000).catch(() => undefined);
}

/**
 * A cleared app meets first run for real (`firstRun: "shown"`). Each document link is tapped once:
 * the placeholder page opens in the browser, whose address bar names it, and back returns.
 */
export default {
  description:
    "A new install opens on 'Welcome to Wayborne' with the four consent lines and the Terms and Privacy links. 'Continue' before ticking the box shows 'Please accept the Terms and Privacy Policy to continue.' and stays. Each link opens its placeholder page (example.com/terms, example.com/privacy) and back returns. Ticking the box and 'Continue' opens car setup at 'Step 1 of 5: Connect'.",
  startsAt: "onboarding",
  firstRun: "shown",
  steps: [
    {
      name: "Onboarding shows the welcome, the consent card and the links",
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
        await app.expectText("onboarding-terms", "Terms of Service");
        await app.expectText("onboarding-privacy", "Privacy Policy");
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
      name: "Terms of Service opens example.com/terms and back returns",
      run: async (app) => {
        await app.press("onboarding-terms");
        await passChromeWelcome(app);
        await app.waitForLabel("example.com/terms", 20_000);
        await app.back();
        await app.waitFor("onboarding-accept");
      },
    },
    {
      name: "Privacy Policy opens example.com/privacy and back returns",
      run: async (app) => {
        await app.press("onboarding-privacy");
        await passChromeWelcome(app);
        await app.waitForLabel("example.com/privacy", 20_000);
        await app.back();
        await app.waitFor("onboarding-accept");
      },
    },
    {
      name: "Accepting and continuing opens car setup",
      run: async (app) => {
        await app.press("onboarding-accept");
        await app.expectAbsent("onboarding-hint");
        await app.press("onboarding-continue");
        await app.waitForText("car-setup-progress", "Step 1 of 5: Connect");
        await app.expectText("car-setup-title", "Plug in your WayCAN");
        await app.expectAbsent("onboarding");
      },
    },
  ],
} satisfies Scenario;
