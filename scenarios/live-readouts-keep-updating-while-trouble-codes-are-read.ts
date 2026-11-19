import type { Scenario } from "../scripts/scenario.ts";

/**
 * Checks and the 1 s poll share the one command channel a command at a time, so while a check
 * runs each poll command waits behind at most one diagnostic command (about 250 ms) and a reading
 * lands about every 1.55 s instead of every second. A poll held off for whole checks would land
 * about every 3 s (1 s, a 1.2 s check, then its own 0.77 s).
 *
 * The replay runs at a quarter of real time, so the panel's "Last update" (on the replay clock)
 * moves slowly enough to see every reading. "Scan again" is pressed again after each sample, so a
 * check (about 1.2 s of replay time with `codes=several`) is running nearly all the time. Over the
 * replay seconds the samples span, readings must arrive at 0.5 per second or more: interleaved
 * gives about 0.65, a blocked poll about 0.33. The drive climbs from plateau A to plateau B (60 to
 * 70 s), so the speed readout moves as well.
 */
const sampleForMs = 44_000;

/** Seconds since midnight of a "5:10:57 AM" time. */
function secondsOf(time: string) {
  const [, hours = "0", minutes = "0", seconds = "0"] = /(\d+):(\d{2}):(\d{2})/.exec(time) ?? [];
  return (Number(hours) % 12) * 3600 + Number(minutes) * 60 + Number(seconds);
}

export default {
  description:
    "While Live's 'Scan again' keeps a trouble code check running, on a replay at a quarter speed, live readings keep arriving at half a reading per second or more (one channel, a command at a time), the speed readout keeps changing as the drive climbs from 45 to 62 mph, and the card still lists the six codes.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The replay connects with the check engine card",
      run: async (app) => {
        await app.openLink(
          "wayborne-redo-dev://dev/scenario?drive=synthetic-commute&start=58&speed=0.25&limits=none&codes=several",
        );
        await app.waitForText("live-connection", /^Connected\./, 30_000);
        await app.waitFor("live-codes-again", 30_000);
      },
    },
    {
      name: "Readings keep arriving while checks run back to back",
      run: async (app) => {
        const updates = new Set<number>();
        const speeds = new Set<string>();
        const started = Date.now();
        while (Date.now() - started < sampleForMs) {
          await app.press("live-codes-again");
          const panel = await app.readText("live-connection");
          const update = /Last update: (.+)\.$/.exec(panel)?.[1];
          if (update !== undefined) updates.add(secondsOf(update));
          speeds.add(await app.readText("live-readout-speed"));
        }
        const times = [...updates].sort((left, right) => left - right);
        const span = (times.at(-1) ?? 0) - (times[0] ?? 0);
        const rate = span > 0 ? (times.length - 1) / span : 0;
        if (span < 8 || rate < 0.5)
          throw new Error(
            `${times.length} readings over ${span} replay seconds (${rate.toFixed(2)} per second): ${times.map((time) => time % 60).join(", ")}.`,
          );
        if (speeds.size < 3)
          throw new Error(`The speed readout took only ${[...speeds].join(", ")}.`);
      },
    },
    {
      name: "The card still lists the six codes",
      run: async (app) => {
        await app.waitForText("live-codes-again", "Scan again", 20_000);
        await app.expectText("live-codes-row-0", "P0171, System Too Lean (Bank 1). Show details");
        await app.expectText(
          "live-codes-row-5",
          "P0455, EVAP System Leak Detected (Large). Show details",
        );
      },
    },
  ],
} satisfies Scenario;
