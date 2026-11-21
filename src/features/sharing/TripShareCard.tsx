import { Image, Text, type TextProps, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { useCSSVariable } from "uniwind";
import type { Position } from "@/features/location";
import { type BandName, bandStyles } from "@/ui/band";
import { Icon } from "@/ui/Icon";
import appIcon from "../../../assets/icon.png";
import { routePath, visibleRoute } from "./routeShape";

/** What a trip's share card shows. A trip with no score shows its miles in the dial instead. */
export type TripCard = {
  startedAt: number;
  /** Every located position in order; the card cuts both ends off before drawing it. */
  route: readonly Position[];
  miles: number;
  minutes: number;
} & ({ kind: "scored"; score: number; band: BandName; eventCount: number } | { kind: "unscored" });

/*
 * The card's drawing geometry, in points, matching the share card tokens in src/ui/tokens.css:
 * a 360 wide card with 24 padding leaves a 312 wide route well, 200 high, whose lower 40 the dial
 * reaches into, so the route is fitted above that strip.
 */
const routeWidth = 312;
const routeHeight = 200 - 40;
const routePadding = 20;
const dialSize = 104;

/** The legacy parts of the day, by the hour each starts. */
const partsOfDay = [
  { from: 5, name: "morning" },
  { from: 12, name: "afternoon" },
  { from: 17, name: "evening" },
  { from: 21, name: "night" },
] as const;

/**
 * "Tuesday evening drive", used instead of the trip title, which names where the trip started
 * and ended. The rest is English, so the weekday is too.
 */
function cardHeading(startedAt: number) {
  const date = new Date(startedAt);
  const hour = date.getHours();
  const part = partsOfDay.findLast((entry) => hour >= entry.from)?.name ?? "night";
  return `${date.toLocaleDateString("en-US", { weekday: "long" })} ${part} drive`;
}

/** "12 min", "1h 5m" or "2h" (legacy ShareCards.tsx formatMinutes). */
function cardMinutes(minutes: number) {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} min`;
  const rest = total % 60;
  return rest > 0 ? `${Math.floor(total / 60)}h ${rest}m` : `${total / 60}h`;
}

/** Text that ignores the system font size, so the fixed 360 by 450 card never overflows. */
function CardText(props: TextProps) {
  return <Text {...props} allowFontScaling={false} />;
}

/** A colour token's value, for SVG strokes, which take colours rather than classes. */
function useColour(token: string) {
  const value = useCSSVariable(token);
  return typeof value === "string" ? value : undefined;
}

/**
 * The legacy trip share card (ShareCards.tsx TripShareCard): the wordmark, the route as a bare
 * line in the score's band colour in a carved well (or "Route hidden for privacy" / "No route
 * recorded"), a heading by weekday and part of day with the date only, a static score dial
 * reaching into the well, three stat tiles, and the footer with the marketing address. A trip
 * with no score uses the legacy passenger layout: miles in the dial, time and average mph. Drawn
 * in whatever theme it is placed in; the share flow places it in the dark one. `onImageSettled`
 * is called once the wordmark has loaded or failed.
 */
export function TripShareCard({
  card,
  onImageSettled,
}: {
  card: TripCard;
  onImageSettled: () => void;
}) {
  const path = routePath(visibleRoute(card.route, card.startedAt), {
    width: routeWidth,
    height: routeHeight,
    padding: routePadding,
  });
  const line = useColour(card.kind === "scored" ? bandStyles[card.band].fill : "--color-primary");
  const underlay = useColour("--color-share-route-shadow");
  const miles = card.miles.toFixed(1);
  return (
    <View testID="share-card" className="h-share-card-height w-share-card-width bg-background p-6">
      <View className="mb-3 flex-row items-center gap-1.5">
        <View className="size-5.5 items-center justify-center overflow-hidden rounded-full">
          <Image source={appIcon} onLoadEnd={onImageSettled} className="size-8.5" />
        </View>
        <CardText className="text-row font-extrabold tracking-code text-text">Wayborne</CardText>
      </View>
      <View className="h-share-route overflow-hidden rounded-panel bg-surface shadow-inset">
        {path ? (
          <Svg width={routeWidth} height={routeHeight}>
            <Path
              d={path}
              fill="none"
              stroke={underlay}
              strokeWidth={10}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <Path
              d={path}
              fill="none"
              stroke={line}
              strokeWidth={5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
        ) : (
          <View className="flex-1 items-center justify-center gap-2 pb-10">
            <Icon name="map-marker-off-outline" className="text-icon-share text-text-muted" />
            <CardText className="text-caption font-semibold text-text-muted">
              {card.route.length > 0 ? "Route hidden for privacy" : "No route recorded"}
            </CardText>
          </View>
        )}
      </View>
      <View className="-mt-10 flex-row gap-3">
        <View className="flex-1 justify-center pt-10">
          <CardText numberOfLines={2} className="text-share-heading font-extrabold text-text">
            {cardHeading(card.startedAt)}
          </CardText>
          <CardText className="mt-0.75 text-small text-text-secondary">
            {new Date(card.startedAt).toLocaleDateString(undefined, {
              month: "short",
              day: "numeric",
              year: "numeric",
            })}
          </CardText>
        </View>
        {card.kind === "scored" ? (
          <StaticDial
            value={String(Math.round(card.score))}
            progress={card.score / 100}
            colour={line}
            label="Score"
          />
        ) : (
          <StaticDial value={miles} progress={1} colour={line} label="Miles" />
        )}
      </View>
      <View className="mt-3 flex-row gap-2.5">
        {card.kind === "scored" ? (
          <>
            <StatTile value={miles} label="Miles" />
            <StatTile value={cardMinutes(card.minutes)} label="Time" />
            <StatTile
              value={String(card.eventCount)}
              label={card.eventCount === 1 ? "Safety event" : "Safety events"}
              good={card.eventCount === 0}
            />
          </>
        ) : (
          <>
            <StatTile value={cardMinutes(card.minutes)} label="Time" />
            <StatTile
              value={card.minutes > 0 ? String(Math.round((card.miles / card.minutes) * 60)) : "-"}
              label="Avg mph"
            />
          </>
        )}
      </View>
      <View className="mt-auto flex-row justify-between">
        <CardText className="text-small font-semibold text-text-secondary">
          Drive safer with Wayborne
        </CardText>
        <CardText className="text-small font-semibold text-text-secondary">gowayborne.com</CardText>
      </View>
    </View>
  );
}

/** The score dial's look without its spring, which a capture would catch mid-sweep. */
function StaticDial({
  value,
  progress,
  colour,
  label,
}: {
  value: string;
  progress: number;
  colour: string | undefined;
  label: string;
}) {
  const track = useColour("--color-share-dial-track");
  const stroke = Math.round(dialSize * 0.075);
  const radius = (dialSize - stroke) / 2 - dialSize * 0.05;
  const circumference = 2 * Math.PI * radius;
  const centre = dialSize / 2;
  return (
    <View className="size-share-dial items-center justify-center rounded-full bg-card shadow-raised">
      <View className="absolute inset-0">
        <Svg width={dialSize} height={dialSize}>
          <Circle
            cx={centre}
            cy={centre}
            r={radius}
            fill="none"
            stroke={track}
            strokeWidth={stroke}
          />
          <Circle
            cx={centre}
            cy={centre}
            r={radius}
            fill="none"
            stroke={colour}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${circumference} ${circumference}`}
            strokeDashoffset={circumference * (1 - Math.min(Math.max(progress, 0), 1))}
            transform={`rotate(-90 ${centre} ${centre})`}
          />
        </Svg>
      </View>
      <CardText className="text-share-dial font-extrabold tracking-share-dial text-text">
        {value}
      </CardText>
      <CardText className="mt-0.5 text-share-dial-label font-extrabold tracking-share-dial-label text-text-secondary uppercase">
        {label}
      </CardText>
    </View>
  );
}

/** One raised stat tile: a value over an uppercase label. `good` turns the value green. */
function StatTile({
  value,
  label,
  good = false,
}: {
  value: string;
  label: string;
  good?: boolean;
}) {
  return (
    <View className="flex-1 items-center rounded-button bg-card px-1.5 py-2.5 shadow-raised">
      <CardText
        numberOfLines={1}
        className={`text-share-stat font-extrabold ${good ? "text-success" : "text-text"}`}
      >
        {value}
      </CardText>
      <CardText
        numberOfLines={1}
        className="mt-0.75 text-share-label font-extrabold tracking-share-label text-text-secondary uppercase"
      >
        {label}
      </CardText>
    </View>
  );
}
