import { readFile } from "node:fs/promises";
import { readDrive } from "../scripts/background-drive.ts";
import type { Driver, Scenario } from "../scripts/scenario.ts";

/** How long the drive records on screen before leaving: about one recorder commit a second. */
const recordMs = 20_000;

/** The calls the stand-in Live Activity host logged so far (standInActivity.ts). */
async function readCalls(app: Driver, name: string): Promise<{ call: string }[]> {
  return JSON.parse(
    await readFile(await app.pullAppFile("files/live-activity.json", name), "utf8"),
  );
}

/** Fails unless the log holds exactly `refused` refused starts and nothing else. */
function expectOnlyRefused(calls: readonly { call: string }[], refused: number) {
  const kinds = calls.map(({ call }) => call);
  if (kinds.length !== refused || kinds.some((kind) => kind !== "refused"))
    throw new Error(
      `Expected ${refused} refused starts and nothing else, got ${kinds.join(", ")}.`,
    );
}

/**
 * The stand-in Live Activity host refuses every start, as iOS does when Live Activities are turned
 * off for the app (`activity=refused`). The commute replays at real speed, so the recorder commits
 * about once a second for 20 s: a start retried on each commit would log some twenty refusals.
 * The owner asks once, then not again for that trip until the app comes back on screen; going home
 * and returning brings exactly one more attempt. The trip itself records throughout as usual.
 */
export default {
  description:
    "With the Live Activity stand-in refusing starts, a 20 s stretch of a real-speed replay logs exactly one refused start. Going home and coming back logs exactly one more. No activity starts, and the trip records one open trip with its samples.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A drive records while starts are refused",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=1&start=8&activity=refused",
        );
        await app.waitForText("live-connection", /^Connected\./, 30_000);
        await app.idle(recordMs);
      },
    },
    {
      name: "One refused start in the whole stretch",
      run: async (app) => {
        expectOnlyRefused(await readCalls(app, "live-activity-on-screen.json"), 1);
      },
    },
    {
      name: "Back on screen, exactly one more attempt",
      run: async (app) => {
        await app.goHome();
        await app.idle(3_000);
        await app.returnToApp();
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.idle(10_000);
        expectOnlyRefused(await readCalls(app, "live-activity-after-return.json"), 2);
      },
    },
    {
      name: "The trip records as usual",
      run: async (app) => {
        const { trips, samples } = readDrive(await app.pullDatabase("database"));
        const [trip, ...others] = trips;
        if (!trip || others.length > 0)
          throw new Error(`Expected one trip, found ${trips.length}.`);
        if (trip.endedAt !== null || trip.suspendedAt !== null)
          throw new Error("The trip should be open and recording.");
        if (samples.length < 15)
          throw new Error(`Expected a recorded trip, found ${samples.length} samples.`);
      },
    },
  ],
} satisfies Scenario;
