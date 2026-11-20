import type { AppLifecycle, AppTransition, MotionSource } from "@/features/phone";
import type { Cancel } from "@/lib/clock";
import type { DriveTimeline, MotionStretch } from "../../../fixtures/drives/drive";
import type { Playhead } from "./playhead";

/** How often the replayed sensor reads, as the legacy DeviceMotion interval. */
const motionIntervalMs = 100;

/** A motion sensor that never reads, as on a phone without one: no sample carries motion. */
export const noMotion: MotionSource = { watch: () => () => {} };

/**
 * The phone's motion sensor for a replayed drive: every 100 ms of the playhead's clock it reads
 * the motion stretch at the playhead, or 0 on both axes outside every stretch, before, during and
 * after the drive. Permission is never asked.
 */
export function createReplayMotion(
  stretches: readonly MotionStretch[],
  playhead: Playhead,
): MotionSource {
  return {
    watch(onReading): Cancel {
      let cancel: Cancel = () => {};
      const read = () => {
        const second = playhead.second();
        const stretch = stretches.find(
          ({ fromSecond, untilSecond }) => second >= fromSecond && second < untilSecond,
        );
        onReading(stretch ? { x: stretch.x, y: stretch.y } : { x: 0, y: 0 });
        cancel = playhead.clock.after(motionIntervalMs, read);
      };
      read();
      return () => cancel();
    },
  };
}

function isTransition(word: string): word is AppTransition {
  return word === "left" || word === "returned" || word === "opened";
}

/**
 * This app's lifecycle for a replayed drive: the steps of the drive's lifecycle script `name`
 * (none when null), each delivered when the playhead reaches its second, and steps already past
 * when a watch starts are skipped. The launch never counts as cold: a replay starts after the app
 * is open.
 */
export function createReplayLifecycle(
  drive: DriveTimeline,
  playhead: Playhead,
  name: string | null,
): AppLifecycle {
  const steps = (name === null ? [] : (drive.lifecycle?.[name] ?? [])).map(
    ({ second, transition }) => {
      if (!isTransition(transition))
        throw new Error(`The fixture's lifecycle step "${transition}" is not a transition.`);
      return { second, transition };
    },
  );
  return {
    launchedInForeground: () => false,
    watch(onTransition): Cancel {
      const cancels = steps
        .filter(({ second }) => second > playhead.second())
        .map(({ second, transition }) =>
          playhead.clock.after((second - playhead.second()) * 1000, () => onTransition(transition)),
        );
      return () => cancels.forEach((cancel) => cancel());
    },
  };
}
