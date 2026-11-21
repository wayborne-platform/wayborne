import type { ReactElement } from "react";
import { Linking, Text } from "react-native";
import type { Position } from "@/features/location";
import type { IconName } from "@/ui/Icon";
import type { TripRoute } from "./routeSnap";

/*
 * What both trip maps share: their props, the looks of pins and badges, the framing, and the
 * routing credit. TripMap.tsx (Apple Maps on iOS) and TripMap.android.tsx (MapLibre) import it.
 */

/** An event pin's colour (combinedEventService.ts getPinColor). */
export type PinColour = "red" | "orange" | "yellow" | "blue" | "purple";

/** The token class that tints a pin of each colour. */
export const pinClasses = {
  red: "text-pin-speeding",
  orange: "text-pin-acceleration",
  yellow: "text-pin-braking",
  blue: "text-pin-turning",
  purple: "text-pin-distraction",
} as const satisfies Record<PinColour, string>;

/**
 * Something drawn at a point that opens a callout when tapped: `label` is what a screen reader
 * says for it, and `callout` the card shown above it while it is selected.
 */
type Mark = {
  id: string;
  testID: string;
  position: Position;
  label: string;
  callout: ReactElement;
};

/** An event pin. */
export type MapPin = Mark & { colour: PinColour };

/**
 * An endpoint badge: the start flag, the end flag, or one pin for a trip whose start and end are
 * the same fix (MapsScreen.tsx renderEndpointMarker).
 */
export type MapBadge = Mark & { kind: "start" | "end" | "single" };

/** What the trip map draws: the route line, the endpoint badges, and the event pins. */
export type TripMapProps = {
  route: TripRoute;
  badges: readonly MapBadge[];
  pins: readonly MapPin[];
};

/** Each badge kind's glyph, fill and border, and glyph colour. */
export const badgeLooks = {
  start: {
    icon: "flag-variant",
    fill: "bg-endpoint-start border-endpoint-start-ink",
    ink: "text-endpoint-start-ink",
  },
  single: {
    icon: "map-marker",
    fill: "bg-endpoint-start border-endpoint-start-ink",
    ink: "text-endpoint-start-ink",
  },
  end: {
    icon: "flag-checkered",
    fill: "bg-endpoint-end border-endpoint-end-ink",
    ink: "text-endpoint-end-ink",
  },
} as const satisfies Record<MapBadge["kind"], { icon: IconName; fill: string; ink: string }>;

/** The least span framed, in degrees, so a short drive is not a street-level close-up (MIN_REGION_DELTA). */
const minSpan = 0.003;
/** Margin around what is drawn, as a factor of its span (REGION_PADDING). */
const framePadding = 1.4;

/** A frame's edges in degrees: west, south, east, north. */
export type Bounds = [west: number, south: number, east: number, north: number];

/**
 * The bounds framing every point with the legacy margin, or null with none. Ported from
 * utils/mapRegion.ts boundingRegion without its antimeridian case.
 */
export function boundsOf(points: readonly Position[]): Bounds | null {
  const [first] = points;
  if (!first) return null;
  let south: number = first.latitude;
  let north: number = first.latitude;
  let west: number = first.longitude;
  let east: number = first.longitude;
  for (const { latitude, longitude } of points) {
    south = Math.min(south, latitude);
    north = Math.max(north, latitude);
    west = Math.min(west, longitude);
    east = Math.max(east, longitude);
  }
  const latitudeSpan = Math.max((north - south) * framePadding, minSpan) / 2;
  const longitudeSpan = Math.max((east - west) * framePadding, minSpan) / 2;
  const latitude = (north + south) / 2;
  const longitude = (east + west) / 2;
  return [
    longitude - longitudeSpan,
    latitude - latitudeSpan,
    longitude + longitudeSpan,
    latitude + latitudeSpan,
  ];
}

/** One tappable credit that opens its source's page. */
export function Link({ label, url }: { label: string; url: string }) {
  return (
    <Text
      accessibilityRole="link"
      onPress={() => void Linking.openURL(url).catch(() => undefined)}
      className="text-attribution text-primary underline"
    >
      {label}
    </Text>
  );
}

export const openStreetMapCopyright = "https://www.openstreetmap.org/copyright";

/** The legacy routing credit, shown while a snapped route is drawn (routeService.ts ROUTE_ATTRIBUTION). */
export function RoutingCredit() {
  return (
    <Text testID="trip-map-attribution-routing" className="text-attribution text-text-secondary">
      Routing by OSRM · Map data © <Link label="OpenStreetMap" url={openStreetMapCopyright} />{" "}
      contributors, ODbL
    </Text>
  );
}
