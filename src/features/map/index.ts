// The trip map: the one map component, and road snapping of a trip's route behind a seam.
export { osrmRouteSnapper, replaceRouteSnapper, type RouteSnapper, snapRoute } from "./routeSnap";
export type { MapBadge, MapPin, PinColour } from "./shared";
export { TripMap } from "./TripMap.android";
