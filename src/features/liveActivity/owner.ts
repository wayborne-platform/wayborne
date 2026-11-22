import { Uniwind } from "uniwind";
import {
  isTripId,
  type TripId,
  readDeviceSetting,
  removeDeviceSetting,
  type TripSnapshot,
  tripDurationMinutes,
  watchTripState,
  writeDeviceSetting,
} from "@/features/drive";
import type { Miles } from "@/features/location";
import { appVisible, watchAppVisibility } from "@/features/phone";
import { formatDistance, formatDuration } from "@/features/trips";
import { bandStyles } from "@/ui/band";
import { type Cancel, type Clock, type ClockTime, toWallTime } from "@/lib/clock";
import {
  type ActivityContent,
  type ActivityRecord,
  type ActivityStep,
  type CurrentActivity,
  decideActivity,
  settleSurvivors,
} from "./decide";
import { type ActivityPalette, activityHost, type TripActivityProps } from "./host";

/** The device setting holding the activity this app last started, as `<activity id> <trip id>`. */
const recordKey = "live-activity";

/** The stored record, or null when there is none or it does not parse. */
function readRecord(): ActivityRecord | null {
  const stored = readDeviceSetting(recordKey);
  if (!stored.ok || stored.value === null) return null;
  const [activity, trip] = stored.value.split(" ");
  return activity && trip && isTripId(trip) ? { activity, trip } : null;
}

/** One colour token's value, or the empty string when Uniwind has none by that name. */
function token(name: string) {
  return String(Uniwind.getCSSVariable(name) ?? "");
}

/** The activity's colours from src/ui/tokens.css, with the band fill of a finished score. */
function paletteFor(content: ActivityContent): ActivityPalette {
  return {
    held: token("--color-activity-held"),
    heldTextLight: token("--color-activity-held-text-light"),
    heldTextDark: token("--color-activity-held-text-dark"),
    badgeLight: token("--color-activity-badge-light"),
    badgeDark: token("--color-activity-badge-dark"),
    badgeTextLight: token("--color-activity-badge-text-light"),
    badgeTextDark: token("--color-activity-badge-text-dark"),
    band:
      content.phase === "finished" && content.band !== null
        ? token(bandStyles[content.band].fill)
        : null,
  };
}

/** "No events", "1 event" or "3 events". Events are a neutral count: the activity never colours them. */
function eventsWords(events: number) {
  return events === 0 ? "No events" : `${events} event${events === 1 ? "" : "s"}`;
}

/** The line under the title, "4.2 mi · 2 events", and how VoiceOver reads it, "4.2 miles, 2 events". */
function lineOf(distance: Miles | null, events: number) {
  const shown = formatDistance(distance);
  const spoken = shown.endsWith(" mi") ? `${shown.slice(0, -3)} miles` : shown;
  return {
    line: `${shown} · ${eventsWords(events)}`,
    lineLabel: `${spoken}, ${eventsWords(events).toLowerCase()}`,
  };
}

/** A trip length as VoiceOver reads it: "under 1 minute", "23 minutes", "1 hour 5 minutes". */
function spokenMinutes(minutes: number) {
  const unit = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
  if (minutes < 1) return "under 1 minute";
  if (minutes < 60) return unit(minutes, "minute");
  const rest = minutes % 60;
  const hours = unit(Math.floor(minutes / 60), "hour");
  return rest > 0 ? `${hours} ${unit(rest, "minute")}` : hours;
}

/** The layout's props for some content, with its times moved onto the wall clock. */
function propsOf(content: ActivityContent, clock: Clock): TripActivityProps {
  const palette = paletteFor(content);
  const wall = toWallTime(clock);
  switch (content.phase) {
    case "recording":
      return {
        phase: "recording",
        startedAt: wall(content.startedAt),
        events: content.events,
        ...lineOf(content.distance, content.events),
        palette,
      };
    case "held":
      return {
        phase: "held",
        droppedAt: wall(content.droppedAt),
        heldUntil: wall(content.heldUntil),
        palette,
      };
    case "finished": {
      const { line, lineLabel } = lineOf(content.distance, content.events);
      const score = content.score === null ? "" : ` Score ${content.score} out of 100.`;
      return {
        phase: "finished",
        score: content.score,
        duration: formatDuration(content.minutes),
        line,
        label: `Wayborne trip saved.${score} ${spokenMinutes(content.minutes)}, ${lineLabel}.`,
        palette,
      };
    }
  }
}

/** A wall-clock date for a time on `clock`, or null for none. */
function dateOf(clock: Clock, at: ClockTime | null) {
  return at === null ? null : new Date(toWallTime(clock)(at));
}

/**
 * Starts the one owner of the trip Live Activity and returns the function that stops it. It
 * follows the recorder's trip state (`watchTripState`) and whether the app is on screen, asks
 * `decideActivity` what to do at each change, and carries the steps out through the current
 * platform host. Distance, events and the finished score come from the trip list the recorder
 * keeps; nothing is computed here. It remembers a trip whose start the platform refused and
 * forgets it when the app comes back on screen, so a refusal is retried then, not on every
 * commit. On the first trip state it settles the activities an earlier
 * run left (see `settleSurvivors`), using the record it keeps of the activity it started. Started
 * beside the recorder, once, at app start.
 */
export function startLiveActivity(): Cancel {
  let latest: TripSnapshot | null = null;
  let current: CurrentActivity | null = null;
  /** The trip whose start the host refused since the app last came on screen. */
  let refused: TripId | null = null;
  let settled = false;

  const apply = (step: ActivityStep, clock: Clock, now: ClockTime) => {
    const host = activityHost();
    switch (step.kind) {
      case "start": {
        const id = host.start(propsOf(step.content, clock), dateOf(clock, step.staleAt));
        if (id === null) {
          refused = step.content.tripId;
          return;
        }
        current = { id, tripId: step.content.tripId, content: step.content, updatedAt: now };
        writeDeviceSetting(recordKey, `${id} ${step.content.tripId}`);
        return;
      }
      case "update":
        if (!current) return;
        current = { ...current, content: step.content, updatedAt: now };
        void host.update(current.id, propsOf(step.content, clock), dateOf(clock, step.staleAt));
        return;
      case "end":
        if (!current) return;
        void host.end(
          current.id,
          step.content && propsOf(step.content, clock),
          dateOf(clock, step.dismissAt),
        );
        current = null;
        removeDeviceSetting(recordKey);
        return;
    }
  };

  const follow = () => {
    if (!latest) return;
    const { state, list, clock } = latest;
    if (!settled) {
      settled = true;
      const { adopt, end } = settleSurvivors(activityHost().instances(), readRecord(), state);
      end.forEach((id) => void activityHost().end(id, null, null));
      current = adopt;
      if (!adopt) removeDeviceSetting(recordKey);
    }
    const now = clock.now();
    const steps = decideActivity(
      {
        state,
        trips: list.status === "loaded" ? list.trips : null,
        visible: appVisible(),
        current,
        refused,
        now,
      },
      tripDurationMinutes,
    );
    steps.forEach((step) => apply(step, clock, now));
  };

  const unwatchTrip = watchTripState((snapshot) => {
    latest = snapshot;
    follow();
  });
  const unwatchVisibility = watchAppVisibility((visible) => {
    // Back on screen, as after a visit to Settings, a refused start may now succeed.
    if (visible) refused = null;
    follow();
  });
  return () => {
    unwatchTrip();
    unwatchVisibility();
  };
}
