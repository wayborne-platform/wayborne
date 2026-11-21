import type { Scenario } from "../scripts/scenario.ts";

/**
 * Replay speed. Slow enough that the relaunch and the second link, about 9 s or 45 drive seconds,
 * end mid-drive and inside the grace period.
 */
const speed = 5;
/**
 * The drive second at `clockFrom`. The host sets `clockFrom`, but the phone's clock places the
 * drive, and the emulator's clock drifts up to about a second either side of the host's. Starting
 * 8 s in keeps the link landing past second 0 whatever the drift, so the first reading is on the
 * drive (before second 0 the virtual car stands as at second 0), and under 30 s in.
 */
const start = 8;
/** The drive second, by the host's clock, at which the app is killed. */
const killAtSecond = 70;
/** The clock origin both links share, set when the drive starts. */
let clockFrom = 0;
/** The same dev link before and after the relaunch, pinned to one timeline by `clockFrom`. */
const link = () =>
  `wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=${speed}&start=${start}&clockFrom=${clockFrom}`;

/**
 * The app is killed at about drive second 70 while the adapter shows Connected, so a trip is
 * recording. The step times the kill by the host's clock rather than by a readout on screen, which
 * holds each plateau only a few seconds. The relaunched app finds the trip open and holds it as
 * dropped at its last reading. The same link starts the replay again; it is pinned to the first
 * one's timeline, so the car is where it has got to meanwhile, the adapter is back inside the
 * 3 minute grace period, and the same trip resumes and runs to the end of the drive. The trip
 * spans the drive's last reading (about 238 s in) minus the second the first reading landed on
 * (under 30 s in): 4 minutes. A trip lost at the kill would start again after it and last about
 * 2. Where the first located sample falls depends on how late the link landed, so the title is
 * only checked to end at Harbor Road and the distance only for its form.
 *
 * Under the legacy rules the relaunch is itself a phone event: the app opens cold into the
 * foreground while a trip is open and current, with no speed reading yet in the new run, so it is
 * "opened while driving", the one kind that scores. The trip is held as dropped then, so the event
 * waits and is written, at its launch time, when the resumed trip takes its next reading. The trip
 * shows one phone pickup, distraction 97 and an Awareness "Phone pickup" deduction; the trip score
 * leaves distraction out. Awareness itself depends on the hour the run happens in, so only the
 * pickup is checked. These match the legacy code run on the same recorded data.
 */
export default {
  description:
    "Start the synthetic commute at 5x, kill and relaunch the app mid-drive while it records, start the same drive again from where the car has got to, and Trips shows one 4 minute trip, not two, whose trip screen counts the relaunch as one phone pickup.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The drive records until mid-way",
      run: async (app) => {
        clockFrom = Date.now();
        await app.openLink(link());
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.idle(
          Math.max(0, clockFrom + ((killAtSecond - start) / speed) * 1000 - Date.now()),
        );
        await app.expectText("live-connection", /^Connected\./);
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
    {
      name: "The relaunch counts as one phone pickup",
      run: async (app) => {
        await app.press("trips-row-0");
        await app.waitFor("trip-score-dial");
        await app.press("trip-factor-awareness");
        await app.waitForText(
          "trip-factor-awareness-summary",
          /^\d+ deductions?\. -\d+(\.\d+)? points$/,
        );
        // Closed again: in a weekday rush hour every record adds a deduction row, hundreds of
        // them, which would push the habits past the scroll's reach.
        await app.press("trip-factor-awareness");
        await app.scrollTo("trip-habit-focus");
        await app.expectText(
          "trip-habit-focus",
          "Dangerous habits: Focused driving. 1 app interaction while driving.",
        );
        await app.scrollTo("trip-stats-footnote");
        await app.expectText("trip-stats-phone-pickups", "Phone pickups 1");
        await app.expectText("trip-stats-left-the-app", "Left the app 0");
      },
    },
  ],
} satisfies Scenario;
