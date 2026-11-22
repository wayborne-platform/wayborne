import { File, Paths } from "expo-file-system";
import type { ActivityHost, TripActivityProps } from "@/features/liveActivity";

/** One call the trip Live Activity owner made, as the stand-in logs it. `at` is wall-clock ms. */
type ActivityCall =
  | { call: "start"; at: number; id: string; props: TripActivityProps; staleDate: number | null }
  | { call: "refused"; at: number; props: TripActivityProps }
  | { call: "update"; at: number; id: string; props: TripActivityProps; staleDate: number | null }
  | {
      call: "end";
      at: number;
      id: string;
      props: TripActivityProps | null;
      dismissAt: number | null;
    };

/** The file a scenario pulls: `files/live-activity.json`, a JSON array of every call in order. */
const logName = "live-activity.json";

/** What the stand-in does with a start: `allowed` starts an activity, `refused` refuses it as iOS can. */
export type StandInStarts = "allowed" | "refused";

/** The one stand-in of this process, so a second scenario link keeps the activities and the log. */
let standIn: ActivityHost | null = null;
/** How the stand-in answers starts, as the latest scenario link set it. */
let starts: StandInStarts = "allowed";

/**
 * A Live Activity host for development builds that runs on Android: it keeps the activities it
 * started as iOS would (an id each, gone once ended) and writes every start, refused start, update
 * and end, with the exact props the layout would get, to `logName` in the app's documents folder,
 * which a scenario reads with `pullAppFile`. With `refused` it refuses every start, as iOS does
 * when Live Activities are turned off. Created once per process, when the log starts empty; a
 * later call only changes how it answers starts.
 */
export function standInActivityHost(answer: StandInStarts): ActivityHost {
  starts = answer;
  if (standIn) return standIn;
  const file = new File(Paths.document, logName);
  const calls: ActivityCall[] = [];
  const showing = new Set<string>();
  let started = 0;
  let writing: Promise<unknown> = Promise.resolve();
  /** Writes the whole log again, after the write before it. */
  const save = () => {
    const text = JSON.stringify(calls, null, 2);
    writing = writing
      .then(() => file.write(text))
      .catch((error: unknown) => console.warn("Could not write the Live Activity log:", error));
  };
  const log = (call: ActivityCall) => {
    calls.push(call);
    save();
  };
  save();
  standIn = {
    instances: () => [...showing],
    start(props, staleDate) {
      if (starts === "refused") {
        log({ call: "refused", at: Date.now(), props });
        return null;
      }
      started += 1;
      const id = `stand-in-${started}`;
      showing.add(id);
      log({ call: "start", at: Date.now(), id, props, staleDate: staleDate?.getTime() ?? null });
      return id;
    },
    async update(id, props, staleDate) {
      if (!showing.has(id)) return;
      log({ call: "update", at: Date.now(), id, props, staleDate: staleDate?.getTime() ?? null });
    },
    async end(id, props, dismissAt) {
      if (!showing.delete(id)) return;
      log({ call: "end", at: Date.now(), id, props, dismissAt: dismissAt?.getTime() ?? null });
    },
  };
  return standIn;
}
