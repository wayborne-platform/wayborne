import {
  Camera,
  GeoJSONSource,
  Layer,
  Map as MapLibreMap,
  Marker,
} from "@maplibre/maplibre-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useCSSVariable, useUniwind } from "uniwind";
import type { Position } from "@/features/location";
import { Icon } from "@/ui/Icon";
import {
  badgeLooks,
  boundsOf,
  Link,
  openStreetMapCopyright,
  pinClasses,
  RoutingCredit,
  type TripMapProps,
} from "./shared";

/*
 * The Android trip map, the only Android code that talks to a map library: MapLibre Native with
 * OpenFreeMap's free vector tiles, which need no key and no account. iOS draws the same props
 * with Apple Maps in TripMap.tsx.
 */

/** OpenFreeMap's styles: Liberty for the light theme, Dark for the dark one. */
const styleUrls = {
  light: "https://tiles.openfreemap.org/styles/liberty",
  dark: "https://tiles.openfreemap.org/styles/dark",
} as const;

/**
 * Points kept clear at the screen's edges when framing, so the floating title bar with its notice
 * and the attribution chip do not cover a badge or pin. The legacy map framed the whole screen.
 */
const overlayClearance = { top: 160, bottom: 48, left: 16, right: 16 };

/** A position as the map library takes it. */
function lngLat({ longitude, latitude }: Position): [number, number] {
  return [longitude, latitude];
}

/**
 * The full-screen map of one trip: the route as one solid line (legacy colour, width 5, round caps
 * and joins), the endpoint badges, and the event pins above them, framed to fit all of them; when
 * a snapped route replaces the recorded one, the frame moves to it over 500 ms. Tapping a pin or
 * badge shows its callout above it, tapping it again or the map hides it, and one shows at a time.
 * The tiles follow the app theme. The attribution chip always credits the tiles and their data,
 * and adds the routing credit while a snapped route is drawn. The trip map screen renders it.
 */
export function TripMap({ route, badges, pins }: TripMapProps) {
  const [selected, setSelected] = useState<string | null>(null);
  const { theme } = useUniwind();
  const look = theme === "dark" ? "dark" : "light";
  const lineColour = useCSSVariable("--color-route-line");
  const lineWidth = useCSSVariable("--spacing-route-line");
  const bounds = boundsOf([
    ...route.points,
    ...badges.map(({ position }) => position),
    ...pins.map(({ position }) => position),
  ]);
  const [initialBounds] = useState(bounds);
  const moved = bounds !== null && bounds.some((edge, index) => edge !== initialBounds?.[index]);
  const toggle = (id: string) => setSelected(selected === id ? null : id);
  const callouts = [...badges, ...pins].filter(({ id }) => id === selected);

  return (
    <View testID={`trip-map-style-${look}`} className="flex-1">
      <MapLibreMap
        style={styles.map}
        mapStyle={styleUrls[look]}
        attribution={false}
        logo={false}
        compass={false}
        onPress={() => setSelected(null)}
      >
        <Camera
          initialViewState={
            initialBounds ? { bounds: initialBounds, padding: overlayClearance } : undefined
          }
          {...(moved ? { bounds, padding: overlayClearance, duration: 500, easing: "ease" } : {})}
        />
        {route.points.length > 1 ? (
          <GeoJSONSource
            id="trip-route"
            data={{
              type: "Feature",
              properties: {},
              geometry: { type: "LineString", coordinates: route.points.map(lngLat) },
            }}
          >
            <Layer
              id="trip-route-line"
              type="line"
              layout={{ "line-cap": "round", "line-join": "round" }}
              paint={{
                "line-color": typeof lineColour === "string" ? lineColour : undefined,
                "line-width": Number.parseFloat(String(lineWidth)),
              }}
            />
          </GeoJSONSource>
        ) : null}
        {badges.map((badge) => (
          <Marker key={badge.id} id={badge.id} lngLat={lngLat(badge.position)} anchor="center">
            <Pressable
              testID={badge.testID}
              accessibilityRole="button"
              accessibilityLabel={badge.label}
              onPress={() => toggle(badge.id)}
              className={`size-6.5 items-center justify-center rounded-full border-2 ${badgeLooks[badge.kind].fill}`}
            >
              <Icon
                name={badgeLooks[badge.kind].icon}
                className={`text-icon-2xs ${badgeLooks[badge.kind].ink}`}
              />
            </Pressable>
          </Marker>
        ))}
        {pins.map((pin) => (
          <Marker key={pin.id} id={pin.id} lngLat={lngLat(pin.position)} anchor="bottom">
            <Pressable
              testID={pin.testID}
              accessibilityRole="button"
              accessibilityLabel={pin.label}
              onPress={() => toggle(pin.id)}
            >
              <Icon name="map-marker" className={`text-icon-pin ${pinClasses[pin.colour]}`} />
            </Pressable>
          </Marker>
        ))}
        {callouts.map((mark) => (
          <Marker
            key={`${mark.id}-callout`}
            id={`${mark.id}-callout`}
            lngLat={lngLat(mark.position)}
            anchor="bottom"
            offset={[0, "colour" in mark ? -42 : -16]}
          >
            {mark.callout}
          </Marker>
        ))}
      </MapLibreMap>
      <Attribution routed={route.kind === "snapped"} />
    </View>
  );
}

/**
 * The credit chip at the bottom left: OpenFreeMap's required tile credit, with each source a
 * link, always; and the legacy routing credit while a snapped route is drawn
 * (MapsScreen.tsx attribution, routeService.ts ROUTE_ATTRIBUTION).
 */
function Attribution({ routed }: { routed: boolean }) {
  return (
    <View
      testID="trip-map-attribution"
      className="absolute bottom-safe-offset-2 left-2 max-w-map-chip rounded-bar bg-map-chip px-2 py-1"
    >
      <Text testID="trip-map-attribution-tiles" className="text-attribution text-text-secondary">
        <Link label="OpenFreeMap" url="https://openfreemap.org" />{" "}
        <Link label="© OpenMapTiles" url="https://www.openmaptiles.org/" /> Data from{" "}
        <Link label="OpenStreetMap" url={openStreetMapCopyright} />
      </Text>
      {routed ? <RoutingCredit /> : null}
    </View>
  );
}

const styles = StyleSheet.create({ map: { flex: 1 } });
