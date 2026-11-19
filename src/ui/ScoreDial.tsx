import { useState } from "react";
import { Animated, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { useCSSVariable } from "uniwind";
import { useSpring } from "@/lib/useSpring";
import { type BandName, bandStyles } from "./band";
import { Icon } from "./Icon";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/**
 * Sizes, from the legacy NeoScoreDial geometry: a disc, a groove inset 5% of the disc, and a puck
 * inside the groove that leaves room for the arc stroke plus 3pt either side. `lg` is Home's dial
 * (196, stroke 11), `sm` the trip screen's (124, stroke 8).
 */
const sizes = {
  lg: { disc: "size-dial", groove: "size-dial-groove", puck: "size-dial-puck", stroke: 11 },
  sm: { disc: "size-dial-sm", groove: "size-dial-sm-groove", puck: "size-dial-sm-puck", stroke: 8 },
} as const;

/** Air between the arc and the groove's edge. */
const groovePad = 3;

/**
 * The one score dial: a raised disc, a carved groove, and a raised puck. With a score, an arc in
 * the band's colour sweeps clockwise from 12 o'clock while the number counts up, with the legacy
 * spring, and the band word sits under the number. Without one (Home before any trip) the puck
 * shows a car over "--". Screen readers hear one element, "<title> 97, Excellent" or
 * "<title>, pending", which already holds the final value while the number counts.
 * Only Home's pending dial uses `lg` so far; a scored `lg` dial comes with Home's score.
 */
export function ScoreDial(
  props: { testID: string; title: string } & (
    | { size: "lg"; score: null }
    | { size: "sm"; score: number; band: { name: BandName; label: string } }
  ),
) {
  const { disc, groove, puck } = sizes[props.size];
  return (
    <View
      testID={props.testID}
      accessible
      accessibilityLabel={
        props.score === null
          ? `${props.title}, pending`
          : `${props.title} ${props.score}, ${props.band.label}`
      }
      className={`${disc} items-center justify-center rounded-full bg-card shadow-raised`}
    >
      <View className={`${groove} items-center justify-center rounded-full bg-groove shadow-inset`}>
        {props.score === null ? (
          <View
            className={`${puck} items-center justify-center rounded-full bg-card shadow-raised`}
          >
            <Icon name="car-info" className="text-icon-dial text-text-muted" />
            <Text className="text-value-lg tabular-nums text-text-secondary">--</Text>
          </View>
        ) : (
          <ScoredFace
            puck={puck}
            stroke={sizes[props.size].stroke}
            score={props.score}
            band={props.band}
          />
        )}
      </View>
    </View>
  );
}

/** The arc, sized from the groove it is drawn in, and the puck with the counting number. */
function ScoredFace({
  puck,
  stroke,
  score,
  band,
}: {
  puck: string;
  stroke: number;
  score: number;
  band: { name: BandName; label: string };
}) {
  const [grooveSize, setGrooveSize] = useState(0);
  const { value, rounded } = useSpring(score);
  const colour = useCSSVariable(bandStyles[band.name].fill);
  const radius = (grooveSize - stroke) / 2 - groovePad;
  const circumference = 2 * Math.PI * radius;
  const centre = grooveSize / 2;
  return (
    <>
      <View
        className="absolute inset-0"
        onLayout={(event) => setGrooveSize(event.nativeEvent.layout.width)}
      >
        {grooveSize > 0 ? (
          <Svg width={grooveSize} height={grooveSize}>
            <AnimatedCircle
              cx={centre}
              cy={centre}
              r={radius}
              stroke={typeof colour === "string" ? colour : undefined}
              strokeWidth={stroke}
              fill="none"
              strokeDasharray={circumference}
              strokeDashoffset={value.interpolate({
                inputRange: [0, 100],
                outputRange: [circumference, 0],
              })}
              strokeLinecap="round"
              transform={`rotate(-90 ${centre} ${centre})`}
            />
          </Svg>
        ) : null}
      </View>
      <View className={`${puck} items-center justify-center rounded-full bg-card shadow-raised`}>
        <Text className="text-dial-sm tracking-dial-sm tabular-nums text-text">{rounded}</Text>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          className={`max-w-full text-micro font-bold ${bandStyles[band.name].text}`}
        >
          {band.label}
        </Text>
      </View>
    </>
  );
}
