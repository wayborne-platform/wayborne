// The phone's location while a drive records, permission to read it, place names for trip titles,
// the posted speed limit where the phone is, and background location updates for an open trip.
export {
  distanceBetween,
  isMetres,
  isMetresPerSecond,
  isMiles,
  type Miles,
  type Position,
  thinRoute,
  toPosition,
  tripDistance,
} from "./geo";
export {
  type BackgroundDelivery,
  backgroundLocationTask,
  backgroundStartFailure,
  newestDeliveredFix,
  readBackgroundLocationPermission,
  reconcileBackgroundLocation,
  requestBackgroundLocationPermission,
  requestServiceNotificationPermission,
} from "./background";
export { deviceLocation } from "./deviceLocation";
export {
  type Fix,
  type LocationProvider,
  lookUpLimit,
  openLocationSettings,
  placeNameOf,
  replaceLocationProvider,
  requestLocationPermission,
  useLocationPermission,
  useSpeedLimit,
  watchLocation,
  watchLocationPermission,
} from "./source";
export {
  isPostedMph,
  type PostedLimit,
  type PostedMph,
  type SpeedLimits,
  unknownLimit,
} from "./speedLimit";
