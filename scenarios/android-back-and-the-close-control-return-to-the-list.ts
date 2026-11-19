import type { Scenario } from "../scripts/scenario.ts";

/**
 * The trip screen is a route above the tabs. Android back and its close control both pop it, and
 * the Trips tab is still selected underneath. A link to a trip id that does not exist shows the
 * not-found state, and closing it returns to the list too.
 */
export default {
  description:
    "Open a finished trip from Trips, press Android back and the list is back. Open it again, tap the close control and the list is back. A link to an unknown trip id shows 'Trip not found', and its close control returns to the list.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A replayed drive finishes as one trip",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=40&clockAt=2026-11-11T10:00",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", "Maple Street → Harbor Road", 90_000);
      },
    },
    {
      name: "Android back closes the trip screen",
      run: async (app) => {
        await app.press("trips-row-0");
        await app.waitFor("trip-screen");
        await app.back();
        await app.waitFor("trips-row-0");
        await app.expectAbsent("trip-screen");
      },
    },
    {
      name: "The close control closes the trip screen",
      run: async (app) => {
        await app.press("trips-row-0");
        await app.waitFor("trip-close");
        await app.press("trip-close");
        await app.waitFor("trips-row-0");
        await app.expectAbsent("trip-screen");
      },
    },
    {
      name: "A link to an unknown trip shows not found, and close returns to the list",
      run: async (app) => {
        await app.openLink("wayborne-redo-dev://trip/0123456789abcdef0123456789abcdef");
        await app.waitFor("trip-not-found");
        await app.press("trip-close");
        await app.waitFor("trips-row-0");
        await app.expectAbsent("trip-screen");
      },
    },
  ],
} satisfies Scenario;
