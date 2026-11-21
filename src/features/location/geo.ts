declare const degrees: unique symbol;
declare const metres: unique symbol;
declare const miles: unique symbol;

/** An angle in decimal degrees, as GPS reports latitude and longitude. */
type Degrees = number & { readonly [degrees]: true };

/** A length in metres. Distances between fixes are measured in it. */
export type Metres = number & { readonly [metres]: true };

/** A length in miles. A trip's distance is shown in it, rounded to 0.1. */
export type Miles = number & { readonly [miles]: true };

declare const metresPerSecond: unique symbol;

/** A speed in metres per second, as GPS reports it. Never mixed with the OBD speed in km/h. */
export type MetresPerSecond = number & { readonly [metresPerSecond]: true };

/** Narrows a reported accuracy to Metres when it is finite and not negative. */
export function isMetres(value: number): value is Metres {
  return Number.isFinite(value) && value >= 0;
}

/** Narrows a reported GPS speed when it is finite and not negative (iOS reports -1 for none). */
export function isMetresPerSecond(value: number): value is MetresPerSecond {
  return Number.isFinite(value) && value >= 0;
}

/** A point on the earth. Only `toPosition` makes one, so both angles are in range. */
export type Position = { readonly latitude: Degrees; readonly longitude: Degrees };

function isDegrees(value: number, limit: number): value is Degrees {
  return Number.isFinite(value) && Math.abs(value) <= limit;
}

/**
 * A position from raw latitude and longitude, or null when either is not a number or out of
 * range. Every fix and every stored sample passes through it.
 */
export function toPosition(latitude: number, longitude: number): Position | null {
  return isDegrees(latitude, 90) && isDegrees(longitude, 180) ? { latitude, longitude } : null;
}

function toMetres(value: number): Metres {
  if (!isMetres(value)) throw new Error(`${value} is not a distance.`);
  return value;
}

/** Narrows a stored or computed distance to Miles when it is a finite, non-negative number. */
export function isMiles(value: number): value is Miles {
  return Number.isFinite(value) && value >= 0;
}

/** The mean earth radius the legacy app measures with (utils/geo.ts EARTH_RADIUS_METERS). */
const earthRadius = 6_371_000;

/** The great-circle distance between two positions by the haversine formula (utils/geo.ts distanceMeters). */
export function distanceBetween(first: Position, second: Position): Metres {
  const radians = (value: number) => (value * Math.PI) / 180;
  const latitudeDelta = radians(second.latitude - first.latitude);
  const longitudeDelta = radians(second.longitude - first.longitude);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(first.latitude)) *
      Math.cos(radians(second.latitude)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return toMetres(earthRadius * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine)));
}

/**
 * A trip's distance: the sum of great-circle distances between consecutive positions, in miles
 * rounded to 0.1, with no outlier or accuracy filter. Null with fewer than two positions, where
 * the legacy rule answered 0. The drive feature passes the trip's located samples in order.
 * Ported from services/tripSummaryService.ts computeTripDistanceMiles.
 */
export function tripDistance(positions: readonly Position[]): Miles | null {
  if (positions.length < 2) return null;
  let total = 0;
  for (let index = 1; index < positions.length; index += 1) {
    const previous = positions[index - 1];
    const next = positions[index];
    if (previous && next) total += distanceBetween(previous, next);
  }
  const rounded = Math.round((total / 1609.34) * 10) / 10;
  if (!isMiles(rounded)) throw new Error(`${rounded} is not a distance in miles.`);
  return rounded;
}

/** Fixes closer together than this, in metres, say nothing new about the road taken. */
const minSpacing = 15;
/** The closest the last fix may be to the one kept before it and still be kept, in metres. */
const minEndSpacing = 2;

/**
 * A route with stationary clusters collapsed: each fix at least 15 m from the one kept before it,
 * and the last fix kept unless it is within 2 m of that one. When more than `limit` remain, an
 * even stride picks `limit` of them, both ends kept. The share card draws the thinned route, and
 * route snapping sends it with a limit of 100. Ported from utils/routePath.ts thinRoutePoints.
 */
export function thinRoute(points: readonly Position[], limit = Number.POSITIVE_INFINITY) {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) return [];
  if (limit <= 1) return [first];
  const spaced = [first];
  for (const point of points.slice(1)) {
    const previous = spaced.at(-1);
    if (previous && distanceBetween(previous, point) >= minSpacing) spaced.push(point);
  }
  const kept = spaced.at(-1);
  if (kept && distanceBetween(kept, last) >= minEndSpacing) spaced.push(last);
  if (spaced.length <= limit) return spaced;
  const stride = (spaced.length - 1) / (limit - 1);
  return Array.from(
    { length: limit },
    (_unused, index) => spaced[Math.round(index * stride)] ?? last,
  );
}
