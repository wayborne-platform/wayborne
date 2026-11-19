// The phone's location while a drive records, permission to read it, place names for trip titles,
// and the posted speed limit where the phone is.
export {
  distanceBetween,
  isMetres,
  isMetresPerSecond,
  isMiles,
  type Miles,
  type Position,
  toPosition,
  tripDistance,
} from "./geo";
export { deviceLocation } from "./deviceLocation";
export {
  type Fix,
  type LocationProvider,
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
