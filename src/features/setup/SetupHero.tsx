import { useId } from "react";
import { View } from "react-native";
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  Path,
  RadialGradient,
  Rect,
  Stop,
  Image as SvgImage,
  Text as SvgText,
} from "react-native-svg";
import { useCSSVariable } from "uniwind";
import waycanRender from "../../../assets/waycan.png";
import type { SetupStep } from "./firstRun";

/** The steps that open with the hero; Permissions and Configure are forms with none. */
export type HeroStep = Extract<SetupStep, "Connect" | "Pair" | "Scan">;

/** What screen readers hear for each step's hero (legacy CarSetupDiagram.tsx LABELS). */
const heroLabels = {
  Connect: "A blue WayCAN connector with a black OBD-II plug",
  Pair: "The WayCAN pairing with a phone over Bluetooth",
  Scan: "The WayCAN reporting speed, RPM, and coolant readings",
} as const satisfies Record<HeroStep, string>;

/** The colour tokens the drawing uses, read once per render. */
const heroTokens = [
  "--color-primary",
  "--color-card",
  "--color-surface",
  "--color-border",
  "--color-text",
  "--color-text-muted",
  "--color-success",
  "--color-hero-ink",
  "--color-ground-shadow",
] as const;

/** A token's value as an SVG colour, or none while it is not resolved. */
function colourOf(value: string | number | undefined) {
  return typeof value === "string" ? value : "none";
}

/**
 * The WayCAN product render in a 120 by 190 box on two soft ground-shadow ellipses, placed in the
 * 360 by 200 hero at `x`, `y` and `scale` (legacy CarSetupDiagram.tsx WiCan).
 */
function WayCan({ x, y, scale, shadow }: { x: number; y: number; scale: number; shadow: string }) {
  return (
    <G transform={`translate(${x} ${y}) scale(${scale})`}>
      <Ellipse cx="60" cy="188" rx="52" ry="5" fill={shadow} opacity={0.22} />
      <Ellipse cx="60" cy="188" rx="42" ry="3" fill={shadow} opacity={0.3} />
      <SvgImage
        href={waycanRender}
        x="-5"
        y="0"
        width="130"
        height="190"
        preserveAspectRatio="xMidYMid meet"
      />
    </G>
  );
}

/**
 * Car setup's hero for its first three steps (legacy CarSetupDiagram.tsx): the WayCAN render on a
 * radial primary glow, alone on Connect, with three Bluetooth arcs and a phone outline on Pair,
 * and with dashed lines to "Speed", "RPM" and "Coolant" chips, each ticked, on Scan. Drawn in a
 * 360 by 200 view box at the full width and 200 high, in the current theme's colours.
 */
export function SetupHero({ step }: { step: HeroStep }) {
  const glow = `${useId().replaceAll(":", "")}-glow`;
  const [
    primary = "none",
    card = "none",
    surface = "none",
    border = "none",
    text = "none",
    faint = "none",
    success = "none",
    ink = "none",
    shadow = "none",
  ] = useCSSVariable([...heroTokens]).map(colourOf);
  const chip = (y: number, label: string) => (
    <G key={label}>
      <Rect
        x="196"
        y={y}
        width="112"
        height="30"
        rx="9"
        fill={card}
        stroke={border}
        strokeWidth="1"
      />
      <SvgText x="209" y={y + 19.5} fontSize="12" fontWeight="600" fill={text}>
        {label}
      </SvgText>
      <Path
        d={`M286 ${y + 15.5} l3.5 3.5 l7 -7`}
        fill="none"
        stroke={success}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </G>
  );
  return (
    <View
      testID="car-setup-hero"
      accessible
      accessibilityRole="image"
      accessibilityLabel={heroLabels[step]}
      className="-mx-2 h-50"
    >
      <Svg width="100%" height={200} viewBox="0 0 360 200">
        <Defs>
          <RadialGradient id={glow} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={primary} stopOpacity={0.2} />
            <Stop offset="1" stopColor={primary} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Ellipse cx="180" cy="104" rx="150" ry="80" fill={`url(#${glow})`} />
        {step === "Connect" ? <WayCan x={123} y={9} scale={0.95} shadow={shadow} /> : null}
        {step === "Pair" ? (
          <>
            <WayCan x={62} y={14} scale={0.9} shadow={shadow} />
            <G stroke={primary} strokeWidth="1.6" fill="none" strokeLinecap="round">
              <Path d="M182 80 a24 24 0 0 1 0 40" opacity={0.9} />
              <Path d="M194 68 a40 40 0 0 1 0 64" opacity={0.6} />
              <Path d="M206 56 a56 56 0 0 1 0 88" opacity={0.35} />
            </G>
            <Rect
              x="240"
              y="36"
              width="64"
              height="128"
              rx="13"
              fill={card}
              stroke={ink}
              strokeWidth="1.6"
            />
            <Rect x="246" y="46" width="52" height="108" rx="7" fill={surface} />
            <Rect x="262" y="39" width="20" height="3" rx="1.5" fill={faint} />
            <Path
              d="M266 88 L278 100 L272 106 V82 L278 88 L266 100"
              fill="none"
              stroke={primary}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        ) : null}
        {step === "Scan" ? (
          <>
            <WayCan x={46} y={14} scale={0.9} shadow={shadow} />
            <G stroke={faint} strokeWidth="1.2" strokeDasharray="2 4" fill="none">
              <Path d="M160 100 H192" />
              <Path d="M160 100 Q176 100 180 63 H192" />
              <Path d="M160 100 Q176 100 180 137 H192" />
            </G>
            {chip(48, "Speed")}
            {chip(85, "RPM")}
            {chip(122, "Coolant")}
          </>
        ) : null}
      </Svg>
    </View>
  );
}

/** The kinds of tip glyph: the OBD-II port, power, and Bluetooth. */
export type TipGlyphKind = "port" | "power" | "bluetooth";

/**
 * A small monochrome glyph for a tip row, in the secondary text colour (legacy CarSetupDiagram.tsx
 * SetupGlyph): the OBD-II port's outline and pins, a power symbol, or the Bluetooth rune.
 */
export function TipGlyph({ kind }: { kind: TipGlyphKind }) {
  const colour = colourOf(useCSSVariable("--color-text-secondary"));
  switch (kind) {
    case "port":
      return (
        <Svg width={34} height={22} viewBox="0 0 48 30">
          <Path
            d="M6 4 H42 Q46 4 45 8 L41 25 Q40 27 37 27 H11 Q8 27 7 25 L3 8 Q2 4 6 4Z"
            fill="none"
            stroke={colour}
            strokeWidth="1.6"
          />
          <G fill={colour}>
            {[13, 18.5, 24, 29.5, 35].map((cx) => (
              <Circle key={`a${cx}`} cx={cx} cy="11" r="1.3" />
            ))}
            {[14.5, 20, 25.5, 31].map((cx) => (
              <Circle key={`b${cx}`} cx={cx} cy="19" r="1.3" />
            ))}
          </G>
        </Svg>
      );
    case "power":
      return (
        <Svg width={22} height={22} viewBox="0 0 24 24">
          <Path
            d="M12 3 v9 M6.5 7.5 a7.5 7.5 0 1 0 11 0"
            fill="none"
            stroke={colour}
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </Svg>
      );
    case "bluetooth":
      return (
        <Svg width={22} height={22} viewBox="0 0 24 24">
          <Path
            d="M7 7 L17 17 L12 22 V2 L17 7 L7 17"
            fill="none"
            stroke={colour}
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );
  }
}
