import type { Scenario } from "../scripts/scenario.ts";

/**
 * Replay speed. Slow enough that the relaunch, about 8 s or 80 drive seconds, ends mid-drive and
 * inside the grace period.
 */
const speed = 10;
/** The clock origin both links share, set when the drive starts. */
let clockFrom = 0;
/** The same dev link before and after the relaunch, pinned to one timeline by `clockFrom`. */
const link = () =>
  `wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=${speed}&start=0&clockFrom=${clockFrom}`;

/**
 * The app is killed at plateau B (drive seconds 70 to 100). The relaunched app finds the trip open
 * and holds it as dropped at its last reading. The same link starts the replay again; it is pinned
 * to the first one's timeline, so the car is where it has got to meanwhile, the adapter is back
 * inside the 3 minute grace period, and the same trip resumes and runs to the end of the drive.
 * The trip spans the drive's last reading (about 238 s in) minus the second the first reading
 * landed on (under 30 s in): 4 minutes. Where the first located sample falls depends on how late
 * the link landed, so the title is only checked to end at Harbor Road and the distance only for
 * its form.
 */
export default {
  description:
    "Start the synthetic commute at 10x, kill and relaunch the app mid-drive, start the same drive again from where the car has got to, and Trips shows one 4 minute trip, not two.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The drive reaches plateau B",
      run: async (app) => {
        clockFrom = Date.now();
        await app.openLink(link());
        await app.waitForText("live-readout-speed", "Speed 62 miles per hour", 60_000);
      },
    },
    {
      name: "The app restarts mid-drive",
      run: async (app) => {
        await app.relaunch("home-screen");
      },
    },
    {
      name: "The drive continues from where the car is",
      run: async (app) => {
        await app.openLink(link());
        await app.waitForText("live-connection", /^Connected\./, 15_000);
      },
    },
    {
      name: "Trips shows one 4 minute trip",
      run: async (app) => {
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", /Harbor Road$/, 180_000);
        await app.expectText(
          "trips-row-0-facts",
          /^Today, \d{1,2}:\d{2}\s[AP]M · 4 min · \d\.\d mi$/,
        );
        await app.expectText("trips-subtitle", "1 completed trip");
        await app.expectAbsent("trips-row-1");
      },
    },
  ],
} satisfies Scenario;
