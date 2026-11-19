import type { Scenario } from "../scripts/scenario.ts";

/** The row's facts, score and events line before the restart. */
const shownBeforeRestart = { facts: "", score: "", events: "" };

/** A finished trip and its stored score are in storage, so a relaunched app lists the same row, word for word. */
export default {
  description:
    "Record the synthetic commute at 40x until Trips shows one finished 4 minute trip, kill and relaunch the app, and Trips shows the same row, score and events line, and '1 completed trip'.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A replayed drive finishes as one trip",
      run: async (app) => {
        await app.openLink("wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=40");
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", "Maple Street → Harbor Road", 90_000);
        await app.expectText(
          "trips-row-0-facts",
          /^Today, \d{1,2}:\d{2}\s[AP]M · 4 min · 2\.7 mi$/,
        );
        shownBeforeRestart.facts = await app.readText("trips-row-0-facts");
        shownBeforeRestart.score = await app.readText("trips-row-0-score");
        shownBeforeRestart.events = await app.readText("trips-row-0-events");
      },
    },
    {
      name: "The app restarts",
      run: async (app) => {
        await app.relaunch("home-screen");
      },
    },
    {
      name: "Trips shows the same one trip",
      run: async (app) => {
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-facts", shownBeforeRestart.facts, 15_000);
        await app.expectText("trips-row-0-title", "Maple Street → Harbor Road");
        await app.expectText("trips-row-0-score", shownBeforeRestart.score);
        await app.expectText("trips-row-0-events", shownBeforeRestart.events);
        await app.expectText("trips-subtitle", "1 completed trip");
        await app.expectAbsent("trips-row-1");
      },
    },
  ],
} satisfies Scenario;
