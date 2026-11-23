import { useRef } from "react";
import { StyleSheet, View } from "react-native";
import MapView, { Callout, type LatLng, Marker, Polyline, type Region } from "react-native-maps";
import { useCSSVariable, useUniwind } from "uniwind";
import { useOnChange } from "@/lib/useOnChange";
import { Icon } from "@/ui/Icon";
import { badgeLooks, type Bounds, boundsOf, RoutingCredit, type TripMapProps } from "./shared";

/*
 * The iOS trip map, the only iOS code that talks to a map library: Apple Maps through
 * react-native-maps with its default provider, as the legacy app drew it, so it needs no key.
 * Android draws the same props with MapLibre in TripMap.android.tsx. MapKit owns the selection:
 * tapping a pin or badge opens its callout, tapping the map or another mark closes it.
 */

/**
 * Points kept clear at the screen's edges when framing: the floating title bar with its notice at
 * the top, and at the bottom Apple's logo and Legal link with the routing chip above them.
 */
const overlayClearance = { top: 160, bottom: 112, left: 16, right: 16 };

/** Stacking on the map: event pins above the endpoint badges, as the legacy map ordered them. */
const layers = { badge: 1, pin: 2 } as const;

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

/**
 * The full-screen map of one trip, with the same props and behaviour as the Android map: the route
 * as one solid line (legacy colour, width 5, round caps and joins), the endpoint badges, and the
 * event pins above them as stock pins in their kind's colour, framed to fit all of them; when a
 * snapped route replaces the recorded one, the frame moves to it. Each mark shows its callout
 * when tapped. Apple Maps follows the app theme and draws its own logo and Legal link; the chip
 * 64 pt above the safe area, clear of them, carries the routing credit while a snapped route is
 * drawn. The trip map screen
 * renders it.
 */
export function TripMap({ route, badges, pins }: TripMapProps) {
  const map = useRef<MapView>(null);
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

  return (
    <View testID={`trip-map-style-${look}`} className="flex-1">
      <MapView
        ref={map}
        style={styles.map}
        userInterfaceStyle={look}
        showsCompass={false}
        initialRegion={bounds ? regionOf(bounds) : undefined}
        onMapReady={() => frame(false)}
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
            <Callout tooltip>{badge.callout}</Callout>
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
          >
            <Callout tooltip>{pin.callout}</Callout>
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
    </View>
  );
}

const styles = StyleSheet.create({ map: { flex: 1 } });
