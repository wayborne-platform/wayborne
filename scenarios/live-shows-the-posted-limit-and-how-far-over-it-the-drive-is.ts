import type { Scenario } from "../scripts/scenario.ts";

/**
 * The synthetic commute in real time from drive second 30, with the fixture's posted limits. The
 * recorder looks up the limit at the latest fix when the trip starts and 5 s after each answer,
 * and an answer holds within 60 m of where it was asked, so on each plateau the limit shows for
 * a few seconds of every five and reads "--" between; each wait below spans at least one lookup.
 * Plateau A (to second 60) is 72 km/h, 44.7 mph, under a 45 mph limit: "At the limit". Plateau B
 * (70 to 100) is 100 km/h, 62.1 mph, under a 50 mph limit: "12 mph over the limit". The city
 * stretch from 104 is 40 km/h, 24.9 mph, where no limit is known. Speeding shows on the screen
 * only; there is no dialog.
 */
export default {
  description:
    "A real-time replay with posted limits: Live's readout shows 'Speed limit 45 mph' and 'At the limit' on the first plateau, then 'Speed limit 50 mph', '12 mph over the limit' and a chart labelled with the posted limit on the second, and '--' with the plain chart subtitle on the city stretch, which has no known limit.",
  startsAt: "home-screen",
  steps: [
    {
      name: "On the first plateau Live shows the 45 mph limit and that the car is at it",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=1&start=30",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.waitForText("live-readout-limit", "Speed limit 45 miles per hour", 15_000);
        await app.waitForText("live-speed-heading-subtitle", "At the limit", 10_000);
        await app.waitForText(
          "live-speed-chart",
          "Speed history. Current speed 45 miles per hour, posted limit 45 miles per hour.",
          10_000,
        );
      },
    },
    {
      name: "On the second plateau Live shows the 50 mph limit and 12 mph over it",
      run: async (app) => {
        // The 50 mph stretch starts at the merge (second 60), so wait for plateau B's speed first.
        await app.waitForText("live-readout-speed", "Speed 62 miles per hour", 60_000);
        await app.waitForText("live-readout-limit", "Speed limit 50 miles per hour", 10_000);
        await app.waitForText("live-speed-heading-subtitle", "12 mph over the limit", 10_000);
        await app.waitForText(
          "live-speed-chart",
          "Speed history. Current speed 62 miles per hour, posted limit 50 miles per hour.",
          10_000,
        );
      },
    },
    {
      name: "On the city stretch no limit is known",
      run: async (app) => {
        await app.waitForText("live-readout-speed", "Speed 25 miles per hour", 60_000);
        await app.waitForText("live-readout-limit", "Speed limit --", 10_000);
        await app.expectText(
          "live-speed-heading-subtitle",
          "Vehicle speed over the last 30 seconds",
        );
        await app.expectText("live-speed-chart", "Speed history. Current speed 25 miles per hour.");
      },
    },
  ],
} satisfies Scenario;
