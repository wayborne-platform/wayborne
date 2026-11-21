import type { Scenario } from "../scripts/scenario.ts";

/**
 * The stand-in's adapter is out of reach from drive second 40 to 70 at 5x. The session tries at
 * once, then 4 s and 8 s later, scans on the third failure, and connects on the first try after
 * the adapter is back, near second 90 (all on the replay clock). The drive starts at 20, so
 * Connected shows for about 4 s first. The adapter is back well inside the 3 minute grace, so the
 * drive stays one trip.
 */
export default {
  description:
    "A replayed drive connects, its adapter goes out of reach mid-drive, Live shows 'Waiting for Replay WayCAN' with 'Retry now', the session reconnects by itself once the adapter is back, and Trips shows one trip.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The drive is connected",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=5&start=20&fault=connection-drops&faultAt=40&backAt=70",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
      },
    },
    {
      name: "The link drops and Live waits with the retry control",
      run: async (app) => {
        await app.waitForText("live-connection", /^Waiting for Replay WayCAN\./, 20_000);
        await app.expectVisible("live-retry");
        await app.expectText("live-connect", "Adapter setup");
      },
    },
    {
      name: "The session reconnects by itself",
      run: async (app) => {
        await app.waitForText("live-connection", /^Connected\./, 60_000);
        await app.expectAbsent("live-retry");
      },
    },
    {
      name: "Trips shows one trip",
      run: async (app) => {
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", /Harbor Road$/, 180_000);
        await app.expectText("trips-subtitle", "1 completed trip");
        await app.expectAbsent("trips-row-1");
      },
    },
  ],
} satisfies Scenario;
