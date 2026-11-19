import type { Scenario } from "../scripts/scenario.ts";

/**
 * The dev-only link `dev/sensor-scan` runs the adapter session's sensor support scan and shows
 * the result in an alert. The virtual car's 0100 mask sets PIDs 01, 0C, 0D, 11 and 20, and 20
 * leads to 0120, which sets 21 only, so the scan reads two ranges and counts six PIDs.
 */
export default {
  description:
    "Before any adapter connects, the dev sensor scan link reports 'Not connected.'. Once the replay is connected, it reports '6 supported. Speed yes, RPM yes, throttle yes.' while Live keeps showing data.",
  startsAt: "home-screen",
  steps: [
    {
      name: "Without a session the scan is not connected",
      run: async (app) => {
        await app.openLink("wayborne-redo-dev://dev/sensor-scan");
        await app.expectDialog("Not connected.");
        await app.answerDialog("OK");
      },
    },
    {
      name: "The replay connects",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&start=30&limits=none",
        );
        await app.waitForText("live-connection", /^Connected\./, 15_000);
      },
    },
    {
      name: "The scan finds six sensors with speed, RPM and throttle",
      run: async (app) => {
        await app.openLink("wayborne-redo-dev://dev/sensor-scan");
        await app.expectDialog("6 supported. Speed yes, RPM yes, throttle yes.");
        await app.answerDialog("OK");
        await app.waitForText("live-connection", /^Connected\./);
        await app.expectText("live-readout-speed", "Speed 45 miles per hour");
      },
    },
  ],
} satisfies Scenario;
