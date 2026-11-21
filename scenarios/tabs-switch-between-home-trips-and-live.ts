import type { Scenario } from "../scripts/scenario.ts";

/** The user moves through the three tabs from the tab bar and each tab shows its own screen. */
export default {
  description:
    "The app opens on Home. Tapping Trips, then Live, then Home in the tab bar shows each screen in turn.",
  startsAt: "home-screen",
  steps: [
    {
      name: "Home is the first screen",
      run: async (app) => {
        // The runner waits for home-screen, which mounts before its title has drawn.
        await app.waitFor("home-title");
      },
    },
    {
      name: "Tapping Trips shows Trips",
      run: async (app) => {
        await app.press("trips-tab");
        await app.waitFor("trips-title");
      },
    },
    {
      name: "Tapping Live shows Live",
      run: async (app) => {
        await app.press("live-tab");
        await app.waitFor("live-title");
      },
    },
    {
      name: "Tapping Home returns to Home",
      run: async (app) => {
        await app.press("home-tab");
        await app.waitFor("home-title");
      },
    },
  ],
} satisfies Scenario;
