import type { Driver, Scenario } from "../scripts/scenario.ts";

/** Walks the three tabs in one appearance and checks each shows its first-run state. */
function walkTabs(appearance: "light" | "dark") {
  return [
    {
      name: `${appearance}: Home shows the dial waiting for a first drive`,
      run: async (app: Driver) => {
        await app.setAppearance(appearance);
        await app.press("home-tab");
        await app.waitFor("home-score-dial");
        await app.expectVisible("home-score-summary");
        await app.expectVisible("home-metrics");
      },
    },
    {
      name: `${appearance}: Trips shows no trips yet`,
      run: async (app: Driver) => {
        await app.press("trips-tab");
        await app.waitFor("trips-empty");
        await app.expectVisible("trips-subtitle");
      },
    },
    {
      name: `${appearance}: Live shows Disconnected and the setup steps`,
      run: async (app: Driver) => {
        await app.press("live-tab");
        await app.waitFor("live-connection");
        await app.expectVisible("live-setup-step-2");
      },
    },
  ];
}

/** A driver with no trips and no adapter sees the first-run state of every tab, in dark and in light. */
export default {
  description:
    "With no trips and no adapter, Home shows the pending score dial and empty metrics, Trips shows 'No trips yet', and Live shows Disconnected with the setup steps. The run walks the tabs in dark, then in light, and captures each screen.",
  startsAt: "home-screen",
  steps: [...walkTabs("dark"), ...walkTabs("light")],
} satisfies Scenario;
