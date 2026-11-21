import type { PinColour } from "@/features/map";
import type { Marker, MarkerEvent } from "@/features/score";

/*
 * What the trip map's event pins say, with the legacy copy (screens/MapsScreen.tsx
 * renderCombinedCallout, services/combinedEventService.ts getPinColor).
 */

type EventKind = MarkerEvent["kind"];

/** A pin's colour by the kind it is drawn as. */
export const pinColours = {
  distraction: "purple",
  speeding: "red",
  unsafeTurning: "blue",
  braking: "yellow",
  acceleration: "orange",
} as const satisfies Record<EventKind, PinColour>;

/** The callout title of a pin whose events are all one kind. */
const titles = {
  distraction: "App Use",
  speeding: "Speeding Details",
  acceleration: "Harsh Acceleration",
  unsafeTurning: "Unsafe Turning",
  braking: "Harsh Braking",
} as const satisfies Record<EventKind, string>;

/**
 * Each kind's header in a callout of several kinds: the legacy emoji header, and the plain words a
 * screen reader says in its place.
 */
const sectionHeaders = {
  distraction: { shown: "🟣 App Use", spoken: "App Use" },
  speeding: { shown: "🔴 Speeding", spoken: "Speeding" },
  acceleration: { shown: "🟠 Acceleration", spoken: "Acceleration" },
  braking: { shown: "🟡 Braking", spoken: "Braking" },
  unsafeTurning: { shown: "🔵 Unsafe Turning", spoken: "Unsafe Turning" },
} as const satisfies Record<EventKind, { shown: string; spoken: string }>;

/** The order a callout lists its kinds in (types/events.ts EventsByType). */
const sectionOrder = [
  "distraction",
  "speeding",
  "acceleration",
  "braking",
  "unsafeTurning",
] as const;

const phoneReasons = {
  "left-the-app": "Left Wayborne while driving",
  "returned-to-the-app": "Returned to Wayborne while driving",
  "opened-while-driving": "Opened Wayborne while driving",
} as const satisfies Record<Extract<MarkerEvent, { kind: "distraction" }>["reason"], string>;

/** One callout line: plain, semibold (`strong`), or the smaller secondary `note`. */
type CalloutLine = { text: string; tone: "plain" | "strong" | "note" };

/** One event's lines, under its kind's header when the callout holds several kinds. */
type CalloutSection = {
  key: string;
  kind: EventKind;
  header: (typeof sectionHeaders)[EventKind] | null;
  lines: readonly CalloutLine[];
};

/**
 * A pin's callout: its title, "2 events at this location" when it holds several kinds, its
 * sections, and `label`, the whole callout as a screen reader says it, without the emoji.
 */
export type MarkerCallout = {
  title: string;
  count: string | null;
  sections: readonly CalloutSection[];
  label: string;
};

/** "Over by: 12 mph", or "Under by" for a speed rounded below the limit (formatSpeedLimitDelta). */
function limitDelta(speed: number, limit: number) {
  const delta = Math.round(speed - limit);
  return delta >= 0 ? `Over by: ${delta} mph` : `Under by: ${Math.abs(delta)} mph`;
}

/** One event's lines, as the legacy callout writes them. */
function linesOf(event: MarkerEvent): CalloutLine[] {
  const plain = (text: string): CalloutLine => ({ text, tone: "plain" });
  const strong = (text: string): CalloutLine => ({ text, tone: "strong" });
  switch (event.kind) {
    case "distraction":
      return [
        plain(phoneReasons[event.reason]),
        ...(event.speed !== null && event.speed > 0
          ? [plain(`Speed: ${Math.round(event.speed)} mph`)]
          : []),
        ...(event.nearest
          ? [{ text: "Placed on the nearest recorded position.", tone: "note" } as const]
          : []),
      ];
    case "speeding":
      return [
        plain(`Speed: ${Math.round(event.speed)} mph | Limit: ${Math.round(event.limit)} mph`),
        strong(limitDelta(event.speed, event.limit)),
      ];
    case "acceleration":
      return [
        plain(`Acceleration: ${event.rate.toFixed(1)} mph/s`),
        plain(`Speed: ${Math.round(event.speed)} mph`),
        strong(
          event.rate > 6
            ? `${(event.rate - 6).toFixed(1)} mph/s over recommended`
            : "Within safe range",
        ),
      ];
    case "braking":
      return [
        plain(`Braking: ${event.rate.toFixed(1)} mph/s`),
        plain(`Speed: ${Math.round(event.speed)} mph`),
        strong(
          event.rate > 8
            ? `${(event.rate - 8).toFixed(1)} mph/s over recommended`
            : "Within safe range",
        ),
      ];
    case "unsafeTurning":
      return [
        plain(`Max G-Force: ${event.force.toFixed(2)}g`),
        // The legacy recorder rated a turn HIGH above 1.5 (loggingService.ts, tripSchema.ts).
        plain(`Severity: ${event.force > 1.5 ? "HIGH" : "MEDIUM"}`),
        plain(`Speed: ${Math.round(event.speed ?? 0)} mph`),
        strong(`${(event.force - event.threshold).toFixed(2)}g over ${event.threshold}g threshold`),
      ];
  }
}

/** Texts joined into one spoken label, one sentence each. */
export function spoken(texts: readonly string[]) {
  return texts.map((text) => text.replace(/\.$/, "")).join(". ");
}

/**
 * The callout of one combined marker: titled by its kind, or "Multiple Events" with the count
 * when it holds several kinds, then each event's lines grouped by kind in the legacy order, each
 * group under its emoji header only when there are several kinds.
 */
export function markerCallout(marker: Marker): MarkerCallout {
  const several = new Set(marker.kinds).size > 1;
  const count = several
    ? `${marker.events.length} event${marker.events.length > 1 ? "s" : ""} at this location`
    : null;
  const title = several ? "Multiple Events" : titles[marker.primary];
  const sections = sectionOrder.flatMap((kind) =>
    marker.events
      .filter((event) => event.kind === kind)
      .map((event, index): CalloutSection => ({
        key: `${kind}-${index}`,
        kind,
        header: several ? sectionHeaders[kind] : null,
        lines: linesOf(event),
      })),
  );
  return {
    title,
    count,
    sections,
    label: spoken([
      title,
      ...(count ? [count] : []),
      ...sections.flatMap(({ header, lines }) => [
        ...(header ? [header.spoken] : []),
        ...lines.map(({ text }) => text),
      ]),
    ]),
  };
}
