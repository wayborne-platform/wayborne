import type { Scenario } from "../scripts/scenario.ts";

/**
 * Replay speed. At 1x with no `clockAt` the replay runs on the wall clock, which keeps time while
 * the app is in the background; a sped-up replay runs on a simulation clock, which Android stops
 * there with every JS timer. The car holds 44 mph or more from drive second 28 to 100.
 */
const speed = 1;
/** When the link opened, by the host's clock; the drive starts within a second of it. */
let clockFrom = 0;
/** Waits until the drive, by the host's clock, reaches `second`. */
const untilSecond = (second: number) =>
  Math.max(0, clockFrom + (second / speed) * 1000 - Date.now());

/**
 * The commute replays in real time with the phone's own motion sensor (`motion=device`) and this app's
 * own lifecycle (`phone=device`): no fixture drives either. The emulator's sensor runs for the
 * whole drive and nothing crashes. The driver presses home at about drive second 40 (72 km/h) and
 * opens the app again at about second 80: 40 s later, past the 30 s debounce. The replayed car
 * sends nothing while the app is away (its timers stop with the app's), so the newest speed
 * reading is still the 72 km/h one, under 60 s old and above 10 mph, both times. The legacy rules
 * record both, "left the app" and "returned to the app", and score neither. The emulator's linear
 * acceleration stays near 0.005 m/s², far under the threshold, so there are no unsafe turns and
 * Calm cornering is good. The time of day is the real one, so the score is not checked.
 */
export default {
  description:
    "Replay the commute in real time on the emulator's own motion sensor and app lifecycle, press home at 72 km/h and come back at 100 km/h: the trip records, 'Left the app 1', 'Phone pickups 0', 'Focused driving. 2 app interactions while driving.', and 'Calm cornering. No unsafe turns detected.'",
  startsAt: "home-screen",
  steps: [
    {
      name: "A drive records on the real sensors",
      run: async (app) => {
        clockFrom = Date.now();
        await app.openLink(
          `wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=${speed}&limits=none&motion=device&phone=device`,
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
      },
    },
    {
      name: "The driver leaves the app while moving",
      run: async (app) => {
        await app.idle(untilSecond(40));
        await app.goHome();
      },
    },
    {
      name: "The driver comes back while moving",
      run: async (app) => {
        await app.idle(untilSecond(80));
        await app.returnToApp();
        await app.waitForText("live-connection", /^Connected\./, 15_000);
      },
    },
    {
      name: "The trip records both, scores neither, and judges cornering",
      run: async (app) => {
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", "Maple Street → Harbor Road", 420_000);
        await app.press("trips-row-0");
        await app.waitFor("trip-score-dial");
        await app.scrollTo("trip-habit-focus");
        await app.expectText(
          "trip-habit-focus",
          "Dangerous habits: Focused driving. 2 app interactions while driving.",
        );
        await app.expectText(
          "trip-habit-cornering",
          "Good habits: Calm cornering. No unsafe turns detected.",
        );
        await app.scrollTo("trip-stats-footnote");
        await app.expectText("trip-stats-phone-pickups", "Phone pickups 0");
        await app.expectText("trip-stats-left-the-app", "Left the app 1");
      },
    },
  ],
} satisfies Scenario;
