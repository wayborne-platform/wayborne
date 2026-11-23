import {
  Gauge,
  HStack,
  Image,
  ProgressView,
  Spacer,
  Text,
  VStack,
  ZStack,
} from "@expo/ui/swift-ui";
import {
  accessibilityElement,
  accessibilityHidden,
  accessibilityLabel,
  background,
  font,
  foregroundStyle,
  frame,
  gaugeStyle,
  kerning,
  lineLimit,
  minimumScaleFactor,
  monospacedDigit,
  multilineTextAlignment,
  offset,
  padding,
  progressViewStyle,
  resizable,
  shapes,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { createLiveActivity, type LiveActivityEnvironment } from "expo-widgets";
import type { TripActivityProps } from "./host";

/**
 * The trip Live Activity's layout, design A of the Live Activity board: the Lock Screen banner and
 * the Dynamic Island's expanded, compact and minimal views for the recording, held (adapter lost)
 * and finished phases, at the board's iPhone point sizes. It runs in the widget extension's own
 * runtime, which keeps only this function's body: every helper and size is declared inside it,
 * and colours and words arrive in the props. iOS draws the trip timer, the countdown and the
 * draining ring from the times in the props, so they stay exact between updates. Content past its
 * stale date (the app stopped updating it) shows "Not updating" instead of a ticking timer.
 */
function TripActivityLayout(props: TripActivityProps, environment: LiveActivityEnvironment) {
  "widget";
  const dark = environment.colorScheme === "dark";
  const { palette } = props;
  const primary = { type: "hierarchical", style: "primary" } as const;
  const secondary = { type: "hierarchical", style: "secondary" } as const;
  const stale = environment.isStale === true && props.phase !== "finished";
  /** The board's point sizes per presentation: the logo or ring, its stroke glyph, and the type. */
  const sizes = {
    banner: { logo: 56, ring: 56, scoreRing: 60, glyph: 19, score: 24, title: 18, timer: 28 },
    expanded: { logo: 48, ring: 48, scoreRing: 48, glyph: 16, score: 19, title: 17, timer: 26 },
    compact: { logo: 24, ring: 24, scoreRing: 24, glyph: 10, score: 16, title: 15, timer: 15 },
    minimal: { logo: 26, ring: 26, scoreRing: 26, glyph: 11, score: 11, title: 11, timer: 11 },
  } as const;
  const line = 14;
  type Place = keyof typeof sizes;

  /** The Wayborne logo at one of the sizes its asset ships at, filling a frame of that size. */
  const logo = (place: Place) => (
    <ZStack modifiers={[frame({ width: sizes[place].logo, height: sizes[place].logo })]}>
      <Image assetName={`WayborneLogo${sizes[place].logo}`} modifiers={[resizable()]} />
    </ZStack>
  );

  /** The neutral event count over the logo's lower right edge, while recording with events. */
  const badge = (events: number, place: Place) =>
    events > 0 && place !== "minimal" && place !== "compact" ? (
      <Text
        modifiers={[
          font({ size: 11, weight: "bold" }),
          monospacedDigit(),
          foregroundStyle(
            dark || place !== "banner" ? palette.badgeTextDark : palette.badgeTextLight,
          ),
          padding({ horizontal: 5 }),
          frame({ minWidth: 18, minHeight: 18 }),
          background(
            dark || place !== "banner" ? palette.badgeDark : palette.badgeLight,
            shapes.capsule(),
          ),
          offset({ x: 3, y: 3 }),
        ]}
      >
        {String(events)}
      </Text>
    ) : null;

  /** The amber pause glyph, inside the draining ring when held. */
  const pause = (place: Place) => (
    <Image systemName="pause.fill" size={sizes[place].glyph} color={palette.held} />
  );

  /** The pause glyph alone when stale, in the logo's frame so the words line up with the other phases. */
  const stalePause = (place: Place) => (
    <ZStack modifiers={[frame({ width: sizes[place].logo, height: sizes[place].logo })]}>
      {pause(place)}
    </ZStack>
  );

  /**
   * The amber ring that drains from the drop to the end of the grace period, with the pause glyph.
   * SwiftUI draws a countdown inside a timed ring and the renderer passes no label to replace it,
   * so a clear foreground hides it while the tint still paints the ring; the timer slot shows it.
   */
  const heldRing = (place: Place, droppedAt: number, heldUntil: number) => (
    <ZStack modifiers={[frame({ width: sizes[place].ring, height: sizes[place].ring })]}>
      <ProgressView
        timerInterval={{ lower: new Date(droppedAt), upper: new Date(heldUntil) }}
        countsDown
        modifiers={[
          progressViewStyle("circular"),
          foregroundStyle("clear"),
          tint(palette.held),
          frame({ width: sizes[place].ring, height: sizes[place].ring }),
        ]}
      />
      {pause(place)}
    </ZStack>
  );

  /**
   * The score arc in its band colour with the number inside, or a check where the number would not
   * fit. The number sits over the gauge rather than in its `currentValueLabel`, which the widget
   * renderer drops (it gives a gauge no children). The number shrinks to fit inside the arc, so a
   * score of 100 does not run over it.
   */
  const scoreRing = (place: Place, score: number | null, check: boolean) =>
    score === null ? (
      logo(place)
    ) : (
      <ZStack
        modifiers={[frame({ width: sizes[place].scoreRing, height: sizes[place].scoreRing })]}
      >
        <Gauge
          value={score}
          min={0}
          max={100}
          modifiers={[
            gaugeStyle("circularCapacity"),
            tint(palette.band ?? palette.held),
            frame({ width: sizes[place].scoreRing, height: sizes[place].scoreRing }),
          ]}
        />
        {check ? (
          <Image systemName="checkmark" size={sizes[place].glyph} />
        ) : (
          <Text
            modifiers={[
              font({ size: sizes[place].score, weight: "bold" }),
              monospacedDigit(),
              kerning(-0.5),
              lineLimit(1),
              minimumScaleFactor(0.5),
              foregroundStyle(primary),
              frame({ width: sizes[place].scoreRing * 0.72 }),
            ]}
          >
            {String(score)}
          </Text>
        )}
      </ZStack>
    );

  /** The leading mark of a presentation: the logo, the held ring, the pause glyph, or the score. */
  const mark = (place: Place) => {
    if (stale) return stalePause(place);
    switch (props.phase) {
      case "recording":
        return (
          <ZStack alignment="bottomTrailing">
            {logo(place)}
            {badge(props.events, place)}
          </ZStack>
        );
      case "held":
        return heldRing(place, props.droppedAt, props.heldUntil);
      case "finished":
        return scoreRing(place, props.score, place === "compact");
    }
  };

  /** The held amber for text: the Lock Screen's light or dark one, always the dark one in the Island. */
  const heldText = (place: Place) =>
    dark || place !== "banner" ? palette.heldTextDark : palette.heldTextLight;

  /** The timer slot: the trip clock, the grace countdown, or the finished trip's length. */
  const timer = (place: Place) => {
    const modifiers = [
      font({ size: sizes[place].timer, weight: "semibold" }),
      monospacedDigit(),
      multilineTextAlignment("trailing"),
      lineLimit(1),
    ];
    if (stale) return null;
    switch (props.phase) {
      case "recording":
        return (
          <Text
            date={new Date(props.startedAt)}
            dateStyle="timer"
            modifiers={[...modifiers, foregroundStyle(primary)]}
          />
        );
      case "held":
        return (
          <Text
            timerInterval={{ lower: new Date(props.droppedAt), upper: new Date(props.heldUntil) }}
            countsDown
            modifiers={[...modifiers, foregroundStyle(heldText(place))]}
          />
        );
      case "finished":
        return place === "compact" || place === "minimal" ? (
          <Text modifiers={[font({ size: sizes[place].score, weight: "bold" }), monospacedDigit()]}>
            {props.score === null ? "" : String(props.score)}
          </Text>
        ) : (
          <Text modifiers={[...modifiers, foregroundStyle(primary)]}>{props.duration}</Text>
        );
    }
  };

  /** The title and the line under it, as the phase words them. */
  const words = (() => {
    if (stale)
      return { title: "Not updating", line: "Open Wayborne to check the trip", label: null };
    switch (props.phase) {
      case "recording":
        return { title: "Recording", line: props.line, label: props.lineLabel };
      case "held":
        return { title: "Adapter lost", line: "Trip held until it comes back", label: null };
      case "finished":
        return { title: "Trip saved", line: props.line, label: null };
    }
  })();

  const title = (place: Place) => (
    <Text
      modifiers={[
        font({ size: sizes[place].title, weight: "semibold" }),
        lineLimit(1),
        foregroundStyle(props.phase === "held" && !stale ? heldText(place) : primary),
      ]}
    >
      {words.title}
    </Text>
  );

  const subtitle = (
    <Text
      modifiers={[
        font({ size: line, weight: "medium" }),
        lineLimit(1),
        foregroundStyle(secondary),
        ...(words.label === null ? [] : [accessibilityLabel(words.label)]),
      ]}
    >
      {words.line}
    </Text>
  );

  /**
   * VoiceOver reads each presentation as one element: the finished one by its whole description,
   * the others by their parts in order, the logo as "Wayborne" and the timers as iOS speaks them.
   */
  const spoken =
    props.phase === "finished"
      ? [accessibilityElement("ignore"), accessibilityLabel(props.label)]
      : [accessibilityElement("combine")];
  const named = (place: Place) => (
    <ZStack modifiers={[accessibilityLabel("Wayborne")]}>{mark(place)}</ZStack>
  );

  return {
    banner: (
      <HStack spacing={14} modifiers={[padding({ all: 14 }), ...spoken]}>
        {named("banner")}
        <VStack alignment="leading" spacing={2}>
          <HStack alignment="firstTextBaseline">
            {title("banner")}
            <Spacer minLength={8} />
            {timer("banner")}
          </HStack>
          {subtitle}
        </VStack>
      </HStack>
    ),
    expandedLeading: <VStack modifiers={spoken}>{named("expanded")}</VStack>,
    expandedTrailing: (
      <VStack modifiers={[accessibilityHidden(props.phase === "finished")]}>
        {timer("expanded")}
      </VStack>
    ),
    expandedBottom: (
      <HStack modifiers={[accessibilityHidden(props.phase === "finished")]}>
        <VStack alignment="leading" spacing={1}>
          {title("expanded")}
          {subtitle}
        </VStack>
        <Spacer minLength={0} />
      </HStack>
    ),
    compactLeading: <VStack modifiers={spoken}>{named("compact")}</VStack>,
    compactTrailing: (
      <VStack modifiers={[frame({ maxWidth: 52, alignment: "trailing" })]}>
        {timer("compact")}
      </VStack>
    ),
    minimal: <VStack modifiers={spoken}>{named("minimal")}</VStack>,
  };
}

/**
 * The trip Live Activity type. Starting, updating and ending it is the iOS host's job
 * (nativeHost.ts); its name is the one ActivityKit stores with each activity.
 */
export const tripActivity = createLiveActivity("WayborneTrip", TripActivityLayout);
