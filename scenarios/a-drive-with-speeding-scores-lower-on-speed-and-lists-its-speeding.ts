import type { Scenario } from "../scripts/scenario.ts";

/**
 * The 10:00 Wednesday commute with the fixture's posted limits. 69 of its 203 samples carry a
 * limit (lookups every 5 s, each holding within 60 m), and 21 of them are on plateau B or the
 * merge, over the 50 mph limit by more than 5 mph: 21 s over the limit, 6.4 mph over the
 * threshold on average, 30.4% of samples with a limit. Speed control is 70, high speed 86, so
 * Speed is 78 and the trip round((70 + 100 + 100 + 86 + 100) / 5) = 91. Speed lost 22 points over
 * 57 rows: 21 speeding samples, then the 36 above 80 mph; the first is at 10:01 local, 55.3 mph
 * on the merge. The 21 speeding pins are each over 50 ft apart, so none cluster; the 100 ft merge
 * joins them into 7 markers, which with one acceleration and one braking marker make 9 events.
 * Every number matches the legacy code run on the same samples.
 */
export default {
  description:
    "After the 10:00 commute with posted limits, the trip screen shows 'Trip score 91, Excellent', 'Events 9' and Speed at 78. Speed opens to '57 deductions, -22 points' starting with '10:01 AM, Speeding, 55.3 mph · 5.3 mph over the 50 mph limit, -0.03'. The speed habit reads '21 sec over the limit · 1 stretch above 80 mph', coaching leads with 'Ease back before speed builds', and the stats read 21s and 6.4 mph over the limit, covering 30.4% of scored speed samples.",
  startsAt: "home-screen",
  steps: [
    {
      name: "A replayed drive with limits finishes and its trip screen opens",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=40&clockAt=2026-11-11T10:00",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", "Maple Street → Harbor Road", 90_000);
        await app.press("trips-row-0");
        await app.waitForText("trip-score-dial", "Trip score 91, Excellent");
        await app.expectText("trip-quick-stats-events", "Events 9");
        await app.expectText("trip-factor-speed", "Speed score 78. Show score deductions.");
        await app.expectText(
          "trip-factor-smoothDriving",
          "Smooth driving score 100. Show score deductions.",
        );
      },
    },
    {
      name: "Speed lists the speeding samples first",
      run: async (app) => {
        await app.press("trip-factor-speed");
        await app.waitForText("trip-factor-speed", "Speed score 78. Hide score deductions.");
        await app.expectText("trip-factor-speed-summary", "57 deductions. -22 points");
        await app.expectText(
          "trip-factor-speed-deduction-0",
          /^10:01\sAM, Speeding, 55\.3 mph · 5\.3 mph over the 50 mph limit, -0\.03$/,
        );
        await app.expectText(
          "trip-factor-speed-deduction-3",
          /^10:01\sAM, Speeding, 62\.1 mph · 12\.1 mph over the 50 mph limit, -0\.8$/,
        );
        await app.press("trip-factor-speed");
        await app.waitForText("trip-factor-speed", "Speed score 78. Show score deductions.");
      },
    },
    {
      name: "The speed habit and coaching name the time over the limit",
      run: async (app) => {
        await app.scrollTo("trip-habit-braking");
        await app.expectText(
          "trip-habit-speed",
          "Dangerous habits: Speed control. 21 sec over the limit · 1 stretch above 80 mph",
        );
        await app.scrollTo("trip-coaching-3");
        await app.expectText("trip-coaching-0", /^Ease back before speed builds\. /);
        await app.expectText("trip-coaching-1", /^Avoid 80\+ mph exposure\. /);
      },
    },
    {
      name: "Trip stats show the time and average over the limit",
      run: async (app) => {
        await app.scrollTo("trip-stats-footnote");
        await app.expectText("trip-stats-time-over-limit", "Time over the limit 21s");
        await app.expectText("trip-stats-average-over-limit", "Average over limit 6.4 mph");
        await app.expectText(
          "trip-stats-footnote",
          "Speeding time covered 30.4% of scored speed samples.",
        );
      },
    },
  ],
} satisfies Scenario;
