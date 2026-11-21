import { router, useLocalSearchParams } from "expo-router";
import { type ReactNode, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { loadTripDetail, type TripDetail } from "@/features/drive";
import { type MapBadge, type MapPin, snapRoute, TripMap } from "@/features/map";
import { useResolved } from "@/lib/useResolved";
import { HeaderIconButton } from "@/ui/HeaderIconButton";
import { tripTitle } from "./format";
import { type MarkerCallout, markerCallout, pinColours, spoken } from "./mapCallouts";

type Found = Extract<TripDetail, { status: "found" }>;

/**
 * What the map screen shows: the map for a trip with located samples, or the no-map state with
 * the trip's title (none when the trip could not be read) and why (MapsScreen.tsx).
 */
type MapScreenState =
  | { kind: "map"; detail: Found & { ends: NonNullable<Found["ends"]> } }
  | { kind: "no-map"; title: string | null; message: string };

/** The map screen's state from the trip read (MapsScreen.tsx loadTripData and its fallbacks). */
function stateOf(detail: TripDetail): MapScreenState {
  switch (detail.status) {
    case "found": {
      const { ends } = detail;
      return ends
        ? { kind: "map", detail: { ...detail, ends } }
        : {
            kind: "no-map",
            title: tripTitle(detail.trip),
            message:
              "This trip does not have saved route points. Choose another trip, or complete a new Live drive with location enabled.",
          };
    }
    case "failed":
      return {
        kind: "no-map",
        title: null,
        message:
          "Unable to load map data for this trip. Try another trip or complete a new Live drive.",
      };
    case "not-found":
      return {
        kind: "no-map",
        title: null,
        message: "This trip does not have enough saved location data for map review.",
      };
  }
}

/** Back to whatever opened the map, or the Trips tab when a link opened the app on it. */
function close() {
  if (router.canGoBack()) router.back();
  else router.replace("/trips");
}

/**
 * The trip map, opened from "View on map" on the trip screen, a Home recent trip row, or a
 * `/trip/<id>/map` link, above the tabs. It reads the trip once when it opens and shows the
 * legacy map screen: the route, endpoint badges, event pins with callouts, a floating title bar
 * with Back, and the attribution. A trip without location shows the no-map state with "Back to
 * trip". Back and Android back return to what opened it. Rendered by `app/trip/[id]/map.tsx`.
 */
export function TripMapScreen() {
  const { id } = useLocalSearchParams<"/trip/[id]/map">();
  const [state] = useState(() => stateOf(loadTripDetail(typeof id === "string" ? id : "")));
  if (state.kind === "no-map")
    return (
      <View
        testID="trip-map-no-location"
        className="flex-1 items-center justify-center bg-background px-8 pt-safe-offset-map-bar"
      >
        {state.title !== null ? (
          <Text
            testID="trip-map-no-location-title"
            accessibilityRole="header"
            numberOfLines={1}
            className="text-center text-row font-semibold text-text"
          >
            {state.title}
          </Text>
        ) : null}
        <Text
          testID="trip-map-no-location-message"
          className="mt-3 mb-4.5 text-center text-message text-text-secondary"
        >
          {state.message}
        </Text>
        <Pressable
          testID="trip-map-back-to-trip"
          accessibilityRole="button"
          onPress={close}
          className="min-h-11 justify-center rounded-chip border border-primary px-3.5 py-2.5 active:opacity-60"
        >
          <Text className="text-subtitle font-semibold text-primary">Back to trip</Text>
        </Pressable>
      </View>
    );
  return <TripMapView detail={state.detail} />;
}

/** "Nov 11, 10:00 AM", as the legacy endpoint callout dates a fix (formatEndpointTime). */
function endpointTime(at: number) {
  return new Date(at).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * The map with its overlays for a trip with located samples. The route starts as the recorded
 * fixes and becomes the snapped route if one arrives (MapsScreen.tsx loadAndSnap).
 */
function TripMapView({ detail }: { detail: Extract<MapScreenState, { kind: "map" }>["detail"] }) {
  const { trip, score, route: recorded, ends } = detail;
  const snapped = useResolved(() => snapRoute(recorded));
  const title = tripTitle(trip);
  const markers = score.kind === "scored" ? score.events.markers : [];
  const places = trip.places.status === "resolved" ? trip.places : { start: null, end: null };
  const single = ends.start.at === ends.end.at;
  const badge = (
    kind: MapBadge["kind"],
    end: typeof ends.start,
    heading: string,
    place: string | null,
  ): MapBadge => {
    const lines = [...(place ? [place] : []), endpointTime(end.at)];
    return {
      id: kind,
      testID: `trip-map-${kind}`,
      kind,
      position: end.position,
      label: heading,
      callout: (
        <Callout testID={`trip-map-${kind}-callout`} label={spoken([heading, ...lines])}>
          <Text className="mb-1.25 text-subtitle font-bold text-text">{heading}</Text>
          {place ? <Text className="mb-0.5 text-subtitle text-text">{place}</Text> : null}
          <Text className="mb-0.5 text-subtitle text-text-secondary">{endpointTime(end.at)}</Text>
        </Callout>
      ),
    };
  };
  const badges = single
    ? [badge("single", ends.start, "Trip start and end", places.start)]
    : [
        badge("start", ends.start, "Trip start", places.start),
        badge("end", ends.end, "Trip end", places.end),
      ];
  const pins = markers.map((marker, index): MapPin => {
    const callout = markerCallout(marker);
    return {
      id: `pin-${index}`,
      testID: `trip-map-pin-${index}`,
      colour: pinColours[marker.primary],
      position: marker.position,
      label: spoken([callout.title, ...(callout.count ? [callout.count] : [])]),
      callout: <PinCallout testID={`trip-map-pin-${index}-callout`} callout={callout} />,
    };
  });
  return (
    <View testID="trip-map-screen" className="flex-1 bg-background">
      <TripMap
        route={snapped ?? { kind: "recorded", points: recorded }}
        badges={badges}
        pins={pins}
      />
      <View className="absolute top-safe-offset-map-bar right-6 left-6 rounded-map-bar bg-card p-1.5 shadow-raised">
        <View className="flex-row items-center">
          <HeaderIconButton
            testID="trip-map-back"
            icon="chevron-left"
            accessibilityLabel="Back"
            onPress={close}
          />
          <View className="min-w-0 flex-1 items-center">
            <Text
              testID="trip-map-title"
              accessibilityRole="header"
              numberOfLines={1}
              className="text-center text-row font-semibold text-text"
            >
              {title}
            </Text>
          </View>
          <View className="w-11" />
        </View>
        {markers.length === 0 ? (
          <Text testID="trip-map-notice" className="mt-2 text-center text-note text-text-secondary">
            No safety events were found for this trip. The map shows where the drive started and
            ended.
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** A callout card (legacy calloutContainer), read as one element with `label`. */
function Callout({
  testID,
  label,
  children,
}: {
  testID: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={label}
      className="min-w-50 rounded-card bg-card p-3 shadow-raised"
    >
      {children}
    </View>
  );
}

const headerClasses = {
  distraction: "text-pin-distraction",
  speeding: "text-pin-speeding",
  acceleration: "text-pin-acceleration",
  braking: "text-pin-braking",
  unsafeTurning: "text-pin-turning",
} as const;

const lineClasses = {
  plain: "text-subtitle text-text",
  strong: "text-subtitle font-semibold text-text",
  note: "text-small text-text-secondary",
} as const;

/** An event pin's callout: its title, the count for several kinds, and each event's lines. */
function PinCallout({ testID, callout }: { testID: string; callout: MarkerCallout }) {
  return (
    <Callout testID={testID} label={callout.label}>
      <Text className="mb-1.25 text-subtitle font-bold text-text">{callout.title}</Text>
      {callout.count ? (
        <Text className="mb-2 text-small text-text-secondary italic">{callout.count}</Text>
      ) : null}
      {callout.sections.map((section) => (
        <View key={section.key} className="mb-2 border-b border-callout-rule pb-1.5">
          {section.header ? (
            <Text className={`mb-0.75 text-small font-semibold ${headerClasses[section.kind]}`}>
              {section.header.shown}
            </Text>
          ) : null}
          {section.lines.map((line) => (
            <Text key={line.text} className={`mb-0.5 ${lineClasses[line.tone]}`}>
              {line.text}
            </Text>
          ))}
        </View>
      ))}
    </Callout>
  );
}
