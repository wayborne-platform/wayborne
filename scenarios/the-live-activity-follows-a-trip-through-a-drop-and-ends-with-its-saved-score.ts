import { readFile } from "node:fs/promises";
import type { Scenario } from "../scripts/scenario.ts";

/** Replay speed. */
const speed = 5;
/** The drive second at `clockFrom`, past second 0 whatever the emulator's clock drift (see the grace scenario). */
const start = 8;
/** The clock origin both links share, set when the drive starts. */
let clockFrom = 0;
/** The dev link, pinned to one timeline by `clockFrom`, so the second finds the car where it has got to. */
const link = (fault: string) =>
  `wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=${speed}&start=${start}&clockFrom=${clockFrom}&fault=connection-drops&faultAt=${fault}`;

/** The 3 minute adapter grace period, which the held countdown runs over. */
const graceMs = 3 * 60_000;
/** How long the finished activity stays on the Lock Screen. */
const finishedForMs = 15 * 60_000;

/** One call of the stand-in Live Activity host, as the app logs it (standInActivity.ts). */
type Call = {
  call: "start" | "update" | "end";
  at: number;
  id: string;
  staleDate?: number | null;
  dismissAt?: number | null;
  props: {
    phase: "recording" | "held" | "finished";
    startedAt?: number;
    droppedAt?: number;
    heldUntil?: number;
    events?: number;
    line?: string;
    score?: number | null;
    duration?: string;
    label?: string;
    palette: { band: string | null; held: string };
  } | null;
};

/** Fails with `message` and the log's phases unless `ok`. */
function expect(ok: boolean, message: string, calls: readonly Call[]) {
  if (!ok)
    throw new Error(
      `${message} Calls: ${calls.map((c) => `${c.call}:${c.props?.phase ?? "none"}`).join(", ")}.`,
    );
}

/**
 * The adapter drops at drive second 60 and comes back within the 3 minute grace period, then
 * drops for good at drive second 150, so the trip ends at that drop after the grace period (36 s
 * at 5x). The dev build's stand-in Live Activity host logs every start, update and end the owner
 * makes, with the props the iOS layout would get; the last step pulls that log into the run
 * folder and checks the sequence: started as recording, held with a countdown to 3 minutes after
 * the drop, recording again from the same start, held again, then ended once as finished with a
 * 15 minute dismissal and the score, length, distance and events the Trips row shows.
 */
export default {
  description:
    "A replayed drive at 5x drops its adapter at second 60, gets it back within the grace period, then loses it for good at second 150. The Live Activity stand-in records start as recording, held until 3 minutes after the drop, recording again, held, and one end as finished with the trip's stored score, length, distance and events as Trips shows them.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The trip starts and the adapter drops",
      run: async (app) => {
        clockFrom = Date.now();
        await app.openLink(link("60"));
        await app.waitForText("live-connection", /^Waiting for Replay WayCAN\./, 60_000);
      },
    },
    {
      name: "The adapter comes back within the grace period",
      run: async (app) => {
        await app.openLink(link("150"));
        await app.waitForText("live-connection", /^Connected\./, 15_000);
      },
    },
    {
      name: "The adapter drops for good and the trip ends at the drop",
      run: async (app) => {
        await app.waitForText("live-connection", /^Waiting for Replay WayCAN\./, 60_000);
        await app.press("trips-tab");
        await app.waitForText("trips-row-0-title", /^(?!Current Trip$)/, 90_000);
        await app.expectText("trips-subtitle", "1 completed trip");
      },
    },
    {
      name: "The activity log matches the trip",
      run: async (app) => {
        const calls: Call[] = JSON.parse(
          await readFile(
            await app.pullAppFile("files/live-activity.json", "live-activity.json"),
            "utf8",
          ),
        );
        const phases = calls
          .map((c) => c.props?.phase ?? "none")
          .filter((phase, index, all) => index === 0 || all[index - 1] !== phase);
        expect(
          JSON.stringify(phases) ===
            JSON.stringify(["recording", "held", "recording", "held", "finished"]),
          `Expected recording, held, recording, held, finished; got ${phases.join(", ")}.`,
          calls,
        );
        const [first] = calls;
        const starts = calls.filter((c) => c.call === "start");
        const ends = calls.filter((c) => c.call === "end");
        expect(first?.call === "start" && starts.length === 1, "Expected one start, first.", calls);
        expect(ends.length === 1 && calls.at(-1)?.call === "end", "Expected one end, last.", calls);
        expect(
          calls.every((c) => c.id === first?.id),
          "Expected one activity id throughout.",
          calls,
        );
        expect(
          first?.staleDate !== undefined &&
            first.staleDate !== null &&
            Math.abs(first.staleDate - first.at - 90_000) < 2_000,
          "Expected the start's stale date 90 s out.",
          calls,
        );

        const helds = calls.filter((c) => c.props?.phase === "held");
        for (const held of helds)
          expect(
            held.props?.heldUntil !== undefined &&
              held.props.droppedAt !== undefined &&
              held.props.heldUntil - held.props.droppedAt === graceMs,
            "Expected every held countdown to end 3 minutes after its drop.",
            calls,
          );
        const resumed = calls.find(
          (c, index) => c.props?.phase === "recording" && calls[index - 1]?.props?.phase === "held",
        );
        // A sped-up replay clock moves against the wall clock, so the trip start converts to a
        // different wall time on each call (earlier as the replay runs ahead); only the system clock
        // keeps it exact, so only its order is checked here.
        expect(
          resumed !== undefined &&
            calls
              .filter((c) => c.props?.phase === "recording")
              .every((c) => c.props?.startedAt !== undefined && c.props.startedAt <= c.at),
          "Expected every recording call to count from a trip start before it.",
          calls,
        );
        expect(
          calls.filter(
            (c, index) => c.props?.phase === "held" && calls[index - 1]?.props?.phase === "held",
          ).length === 0,
          "Expected no held update that changes nothing.",
          calls,
        );

        const end = ends[0];
        const finished = end?.props;
        expect(
          finished?.phase === "finished",
          "Expected the end to carry the finished content.",
          calls,
        );
        expect(
          end?.dismissAt !== undefined &&
            end.dismissAt !== null &&
            Math.abs(end.dismissAt - end.at - finishedForMs) < 2_000,
          "Expected the finished activity to stay 15 minutes.",
          calls,
        );
        expect(
          typeof finished?.palette.band === "string" &&
            /^#[0-9a-f]{6}$/i.test(finished.palette.band),
          `Expected a band colour from the tokens, got ${finished?.palette.band}.`,
          calls,
        );

        // The finished numbers are the Trips row's: score chip, "<when> · <length> · <distance>", events.
        const score = await app.readText("trips-row-0-score");
        const facts = (await app.readText("trips-row-0-facts")).split(" · ");
        const events = await app.readText("trips-row-0-events");
        const eventCount = events === "No safety events" ? 0 : Number.parseInt(events, 10);
        const [distance, eventsWords] = (finished?.line ?? "").split(" · ");
        expect(
          String(finished?.score) === score,
          `Score ${finished?.score} is not Trips' ${score}.`,
          calls,
        );
        expect(
          finished?.duration === facts[1],
          `Length ${finished?.duration} is not Trips' ${facts[1]}.`,
          calls,
        );
        expect(distance === facts[2], `Distance ${distance} is not Trips' ${facts[2]}.`, calls);
        expect(
          eventsWords ===
            (eventCount === 0 ? "No events" : `${eventCount} event${eventCount === 1 ? "" : "s"}`),
          `Events "${eventsWords}" are not Trips' "${events}".`,
          calls,
        );
        expect(
          finished?.label?.startsWith(`Wayborne trip saved. Score ${score} out of 100.`) === true,
          `Unexpected VoiceOver label "${finished?.label}".`,
          calls,
        );
      },
    },
  ],
} satisfies Scenario;
