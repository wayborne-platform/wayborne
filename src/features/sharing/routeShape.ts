import { distanceBetween, type Position } from "@/features/location";

/*
 * A trip's route as the share card draws it: a bare shape with both ends cut off, so a shared
 * image never runs up to a driver's home or workplace. Ported from the legacy utils/routePath.ts
 * (thinRoutePoints, hideRouteEnds, fitRouteToBox) and utils/geo.ts distanceToPolylineMeters.
 */

/** Fixes closer together than this, in metres, say nothing new about the road taken. */
const minSpacing = 15;
/** The closest the last fix may be to the one before it and still be kept, in metres. */
const minEndSpacing = 2;
const metresPerDegreeLatitude = 111_320;

/** The route with stationary clusters collapsed, both ends kept. */
function spacedOut(points: readonly Position[]) {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) return [];
  const spaced = [first];
  for (const point of points.slice(1)) {
    const previous = spaced.at(-1);
    if (previous && distanceBetween(previous, point) >= minSpacing) spaced.push(point);
  }
  const kept = spaced.at(-1);
  if (kept && distanceBetween(kept, last) >= minEndSpacing) spaced.push(last);
  return spaced;
}

type Local = { x: number; y: number };

/** Metres from `origin` to the closest point of a polyline, on a local flat projection. */
function distanceToLine(origin: Position, line: readonly Position[]) {
  const longitudeScale = metresPerDegreeLatitude * Math.cos((origin.latitude * Math.PI) / 180);
  const local = (point: Position): Local => ({
    x: (point.longitude - origin.longitude) * longitudeScale,
    y: (point.latitude - origin.latitude) * metresPerDegreeLatitude,
  });
  const closest = (start: Local, end: Local): Local => {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = dx * dx + dy * dy;
    if (length === 0) return start;
    const t = Math.min(1, Math.max(0, -(start.x * dx + start.y * dy) / length));
    return { x: start.x + dx * t, y: start.y + dy * t };
  };
  const [first, ...rest] = line.map(local);
  if (!first) return Number.POSITIVE_INFINITY;
  let previous = first;
  let best = Math.hypot(first.x, first.y);
  for (const current of rest) {
    const point = closest(previous, current);
    best = Math.min(best, Math.hypot(point.x, point.y));
    previous = current;
  }
  return best;
}

/** FNV-1a over a string, as the legacy syncTripLedger.ts fnv1a, so each trip cuts the same way every time. */
function fnv1a(text: string) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/**
 * The part of a route a card may draw. Each end is cut at the first fix that is both a trim
 * (520 to 900 m of driving) and a radius (300 to 500 m in a straight line) from that end, the
 * amounts picked per trip and per end from `startedAt` (legacy ShareCards.tsx routePrivacy). Of
 * what is left, only the longest run that never comes within the smaller radius of either end is
 * kept. Fewer than two points means nothing may be drawn.
 */
export function visibleRoute(points: readonly Position[], startedAt: number) {
  const pick = (key: string, min: number, max: number) =>
    min + (fnv1a(`${new Date(startedAt).toISOString()}:${key}`) % (max - min + 1));
  const startTrim = pick("start-trim", 520, 900);
  const endTrim = pick("end-trim", 520, 900);
  const startRadius = pick("start", 300, 500);
  const endRadius = pick("end", 300, 500);

  const trace = spacedOut(points);
  const first = trace[0];
  const last = trace.at(-1);
  if (!first || !last) return [];
  let travelled = 0;
  const along = trace.map((point, index) => {
    const previous = trace[index - 1];
    if (previous) travelled += distanceBetween(previous, point);
    return travelled;
  });
  const startCut = trace.findIndex(
    (point, index) =>
      (along[index] ?? 0) >= startTrim && distanceBetween(point, first) >= startRadius,
  );
  const endCut = trace.findLastIndex(
    (point, index) =>
      travelled - (along[index] ?? 0) >= endTrim && distanceBetween(point, last) >= endRadius,
  );
  if (startCut < 0 || endCut < startCut) return [];

  const zone = Math.min(startRadius, endRadius);
  const clear = (drawn: readonly Position[]) =>
    distanceToLine(first, drawn) >= zone && distanceToLine(last, drawn) >= zone;
  let longest: Position[] = [];
  let run: Position[] = [];
  for (const point of trace.slice(startCut, endCut + 1)) {
    if (!clear([point])) {
      run = [];
      continue;
    }
    const previous = run.at(-1);
    if (previous && !clear([previous, point])) run = [];
    run.push(point);
    if (run.length > longest.length) longest = run;
  }
  return longest;
}

/**
 * The route as SVG path data in a `width` by `height` box with `padding` on every side, y growing
 * down, one scale for both axes so the shape is not stretched. Null when it never moved.
 */
export function routePath(
  points: readonly Position[],
  { width, height, padding }: { width: number; height: number; padding: number },
) {
  const trace = spacedOut(points);
  if (trace.length < 2) return null;
  const meanLatitude = trace.reduce((sum, point) => sum + point.latitude, 0) / trace.length;
  const xScale = Math.cos((meanLatitude * Math.PI) / 180);
  let longitude: number = trace[0]?.longitude ?? 0;
  const projected = trace.map((point, index) => {
    const previous = trace[index - 1];
    // Unwrapped, so a drive across the 180th meridian stays continuous.
    if (previous)
      longitude += ((((point.longitude - previous.longitude + 180) % 360) + 360) % 360) - 180;
    // North is up, and y grows down.
    return { x: longitude * xScale, y: 0 - point.latitude };
  });
  const xs = projected.map((point) => point.x);
  const ys = projected.map((point) => point.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const spanX = Math.max(...xs) - minX;
  const spanY = Math.max(...ys) - minY;
  if (spanX <= 0 && spanY <= 0) return null;
  const scale = Math.min(
    spanX > 0 ? (width - padding * 2) / spanX : Infinity,
    spanY > 0 ? (height - padding * 2) / spanY : Infinity,
  );
  const offsetX = (width - spanX * scale) / 2;
  const offsetY = (height - spanY * scale) / 2;
  return projected
    .map(
      (point, index) =>
        `${index === 0 ? "M" : "L"}${(offsetX + (point.x - minX) * scale).toFixed(1)} ${(offsetY + (point.y - minY) * scale).toFixed(1)}`,
    )
    .join(" ");
}
