import type { Scenario } from "../scripts/scenario.ts";

/**
 * Replay speed. The link reaches the app a second or two after `clockFrom`, which is that many
 * times `speed` drive seconds lost before the first reading; at 10x the trip still rounds to 4
 * minutes.
 */
const speed = 10;
/** The clock origin both links share, set when the drive starts. */
let clockFrom = 0;
/** The dev link, pinned to one timeline by `clockFrom`, so the second finds the car where it has got to. */
const link = (fault: string) =>
  `wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=${speed}&start=0&clockFrom=${clockFrom}${fault}`;

/**
 * The link drops at drive second 60. The adapter comes back seconds later, inside the 3 minute
 * grace period, on the same drive's timeline, so the trip resumes and runs to the end of the
 * drive: about 238 s minus the second the first reading landed on (under 30 s in), 4 minutes.
 * Where the first located sample falls depends on how late the link landed, so the title is only
 * checked to end at Harbor Road and the distance only for its form.
 */
export default {
  description:
    "The synthetic commute at 10x loses its adapter at drive second 60. The adapter comes back within the grace period and the drive finishes. Trips shows one 4 minute trip.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The adapter drops mid-drive",
      run: async (app) => {
        clockFrom = Date.now();
        await app.openLink(link("&fault=connection-drops&faultAt=60"));
        await app.waitForText("live-connection", /^Waiting for Replay WiCAN\./, 60_000);
      },
    },
    {
      name: "The adapter comes back and the drive continues",
      run: async (app) => {
        await app.openLink(link(""));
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
