import { useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import MapView, {
  Callout,
  type LatLng,
  Marker,
  type Point,
  Polyline,
  type Region,
} from "react-native-maps";
import { useCSSVariable, useUniwind } from "uniwind";
import { useOnChange } from "@/lib/useOnChange";
import { Icon } from "@/ui/Icon";
import {
  badgeLooks,
  type Bounds,
  boundsOf,
  type MapBadge,
  type MapPin,
  RoutingCredit,
  type TripMapProps,
} from "./shared";

/*
 * The iOS trip map, the only iOS code that talks to a map library: Apple Maps through
 * react-native-maps with its default provider, as the legacy app drew it, so it needs no key.
 * Android draws the same props with MapLibre in TripMap.android.tsx. MapKit owns the selection:
 * tapping a pin or badge selects it, tapping the map or another mark deselects it. The app draws
 * the selected mark's callout itself, above the map, because MapKit's callout clips a tall card
 * and cannot scroll it.
 */

/**
 * Points kept clear at the screen's edges: when framing, and for the callout card. At the top the
 * floating title bar with its notice, at the bottom Apple's logo and Legal link with the routing
 * chip above them, and a gutter at each side.
 */
const overlayClearance = { top: 160, bottom: 112, left: 16, right: 16 };

/** Stacking on the map: event pins above the endpoint badges, as the legacy map ordered them. */
const layers = { badge: 1, pin: 2 } as const;

/**
 * Points between a mark's coordinate and its callout card: `above` to the card's bottom edge when
 * the card sits over the mark, `below` to its top edge when it sits under it. A selected stock pin
 * stands about 48 pt over its coordinate (where MapKit's callout sat before); a 26 pt badge is
 * centred on it.
 */
const calloutGap = {
  pin: { above: 48, below: 8 },
  badge: { above: 16, below: 16 },
} as const;

/** A frame's south-west and north-east corners, the two points the camera fits. */
function corners([west, south, east, north]: Bounds): LatLng[] {
  return [
    { latitude: south, longitude: west },
    { latitude: north, longitude: east },
  ];
}

/** A frame as a centre and spans, how the map takes its first region before the padded fit. */
function regionOf([west, south, east, north]: Bounds): Region {
  return {
    latitude: (south + north) / 2,
    longitude: (west + east) / 2,
    latitudeDelta: north - south,
    longitudeDelta: east - west,
  };
}

/** A colour token's value as the map library takes it, or undefined for its default. */
function colourOf(token: string | number | undefined) {
  return typeof token === "string" ? token : undefined;
}

type Size = { width: number; height: number };

/** Where a mark sits on screen, in points from the map's top left, once the map has said. */
type Anchor = Point & { id: string };

/**
 * Where the callout card goes for a mark at `anchor`: above the mark when the card fits there or
 * there is more room above than below, else below it; never past `overlayClearance`, and at most
 * half the map's height, past which its rows scroll. Across, it centres on the mark and slides in
 * from a side edge. `card` is the card's natural size, `map` the map view's size.
 */
function placementOf(anchor: Point, gap: { above: number; below: number }, card: Size, map: Size) {
  const bottomEdge = anchor.y - gap.above;
  const topEdge = anchor.y + gap.below;
  const roomAbove = bottomEdge - overlayClearance.top;
  const roomBelow = map.height - overlayClearance.bottom - topEdge;
  const above = card.height <= roomAbove || roomAbove >= roomBelow;
  const maxHeight = Math.max(0, Math.min(map.height / 2, above ? roomAbove : roomBelow));
  const rightmost = map.width - overlayClearance.right - card.width;
  const left = Math.max(overlayClearance.left, Math.min(anchor.x - card.width / 2, rightmost));
  return {
    vertical: above ? { bottom: map.height - bottomEdge } : { top: topEdge },
    left,
    maxHeight,
    scrolls: card.height > maxHeight,
  };
}

/**
 * The full-screen map of one trip, with the same props and behaviour as the Android map: the route
 * as one solid line (legacy colour, width 5, round caps and joins), the endpoint badges, and the
 * event pins above them as stock pins in their kind's colour, framed to fit all of them; when a
 * snapped route replaces the recorded one, the frame moves to it. The selected mark shows its
 * callout card over it, or under it near the top, kept clear of the title bar and the screen's
 * edges and following the mark as the map moves; a card taller than half the map scrolls, and
 * scrolling it does not move the map. Apple Maps follows the app theme and draws its own logo and
 * Legal link; the chip 64 pt above the safe area, clear of them, carries the routing credit while
 * a snapped route is drawn. The trip map screen renders it.
 */
export function TripMap({ route, badges, pins }: TripMapProps) {
  const map = useRef<MapView>(null);
  const [size, setSize] = useState<Size | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [card, setCard] = useState<(Size & { id: string }) | null>(null);
  const { theme } = useUniwind();
  const look = theme === "dark" ? "dark" : "light";
  const [lineColour, lineWidth, red, orange, yellow, blue, purple] = useCSSVariable([
    "--color-route-line",
    "--spacing-route-line",
    "--color-pin-speeding",
    "--color-pin-acceleration",
    "--color-pin-braking",
    "--color-pin-turning",
    "--color-pin-distraction",
  ]);
  const pinColours = { red, orange, yellow, blue, purple };
  const bounds = boundsOf([
    ...route.points,
    ...badges.map(({ position }) => position),
    ...pins.map(({ position }) => position),
  ]);
  const frame = (animated: boolean) => {
    if (bounds)
      map.current?.fitToCoordinates(corners(bounds), { edgePadding: overlayClearance, animated });
  };
  useOnChange(bounds?.join() ?? "", () => frame(true));

  const marks: readonly (MapBadge | MapPin)[] = [...badges, ...pins];
  const current = marks.find(({ id }) => id === selected);
  // Asks the map where a mark is on screen now; the answer lands in `anchor`.
  const locate = (mark: MapBadge | MapPin | undefined) => {
    if (!mark) return;
    map.current
      ?.pointForCoordinate(mark.position)
      .then((point) => setAnchor({ id: mark.id, x: point.x, y: point.y }))
      .catch(() => undefined);
  };
  const select = (mark: MapBadge | MapPin) => {
    setSelected(mark.id);
    setAnchor(null);
    locate(mark);
  };
  const deselect = (id: string) => setSelected((shown) => (shown === id ? null : shown));

  const onScreen =
    size !== null &&
    anchor !== null &&
    anchor.x >= 0 &&
    anchor.x <= size.width &&
    anchor.y >= 0 &&
    anchor.y <= size.height;
  const callout =
    current && onScreen && anchor.id === current.id
      ? {
          mark: current,
          maxWidth: size.width - overlayClearance.left - overlayClearance.right,
          measured: card?.id === current.id ? card : null,
          place: placementOf(
            anchor,
            "colour" in current ? calloutGap.pin : calloutGap.badge,
            card?.id === current.id ? card : { width: 0, height: 0 },
            size,
          ),
        }
      : null;

  return (
    <View
      testID={`trip-map-style-${look}`}
      className="flex-1"
      onLayout={({ nativeEvent: { layout } }) =>
        setSize({ width: layout.width, height: layout.height })
      }
    >
      <MapView
        ref={map}
        style={styles.map}
        userInterfaceStyle={look}
        showsCompass={false}
        initialRegion={bounds ? regionOf(bounds) : undefined}
        onMapReady={() => frame(false)}
        onRegionChange={() => locate(current)}
        onRegionChangeComplete={() => locate(current)}
      >
        {route.points.length > 1 ? (
          <Polyline
            coordinates={[...route.points]}
            strokeColor={colourOf(lineColour)}
            strokeWidth={Number.parseFloat(String(lineWidth))}
            lineCap="round"
            lineJoin="round"
          />
        ) : null}
        {badges.map((badge) => (
          <Marker
            key={badge.id}
            identifier={badge.id}
            coordinate={badge.position}
            zIndex={layers.badge}
            onSelect={() => select(badge)}
            onDeselect={() => deselect(badge.id)}
          >
            <View
              testID={badge.testID}
              accessible
              accessibilityRole="button"
              accessibilityLabel={badge.label}
              className={`size-6.5 items-center justify-center rounded-full border-2 ${badgeLooks[badge.kind].fill}`}
            >
              <Icon
                name={badgeLooks[badge.kind].icon}
                className={`text-icon-2xs ${badgeLooks[badge.kind].ink}`}
              />
            </View>
          </Marker>
        ))}
        {pins.map((pin) => (
          <Marker
            key={pin.id}
            identifier={pin.id}
            testID={pin.testID}
            accessibilityLabel={pin.label}
            title={pin.label}
            titleVisibility="hidden"
            coordinate={pin.position}
            pinColor={colourOf(pinColours[pin.colour])}
            zIndex={layers.pin}
            onSelect={() => select(pin)}
            onDeselect={() => deselect(pin.id)}
          >
            {/* Empty, so MapKit shows no bubble of its own for the title, which names the pin. */}
            <Callout tooltip />
          </Marker>
        ))}
      </MapView>
      {route.kind === "snapped" ? (
        <View
          testID="trip-map-attribution"
          className="absolute bottom-safe-offset-16 left-2 max-w-map-chip rounded-bar bg-map-chip px-2 py-1"
        >
          <RoutingCredit />
        </View>
      ) : null}
      {callout ? (
        <View
          key={callout.mark.id}
          className={`absolute left-0 rounded-card bg-card shadow-raised ${callout.measured ? "" : "opacity-0"}`}
          style={{
            ...callout.place.vertical,
            maxWidth: callout.maxWidth,
            transform: [{ translateX: callout.place.left }],
          }}
        >
          {/* Moved across by transform, not `left`, so where it sits never changes how wide it lays out. */}
          <ScrollView
            className="overflow-hidden rounded-card"
            style={{ maxHeight: callout.place.maxHeight }}
            scrollEnabled={callout.place.scrolls}
            onContentSizeChange={(width, height) => setCard({ id: callout.mark.id, width, height })}
          >
            {callout.mark.callout}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ map: { flex: 1 } });
