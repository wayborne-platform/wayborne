import { z } from "zod";
import { create } from "zustand";
import { type Position, thinRoute, toPosition } from "@/features/location";

/*
 * Road-following geometry for a drive from the public OSRM demo server, as the legacy app gets it
 * (services/routeService.ts): map matching of the recorded trace first, else the road route
 * between its two ends. It sends the trip's thinned coordinates to that third-party server. The
 * development feature replaces it with the replayed drive's own route, so scenarios use no network.
 */

/**
 * The line the trip map draws: the recorded fixes, or a snapped route on the roads, `matched`
 * from the recorded trace or `routed` between its two ends. Only a snapped route carries the
 * OSRM attribution.
 */
export type TripRoute =
  | { kind: "recorded"; points: readonly Position[] }
  | { kind: "snapped"; source: "matched" | "routed"; points: readonly Position[] };

/** A snapped route. */
type SnappedRoute = Extract<TripRoute, { kind: "snapped" }>;

/**
 * Where snapped routes come from. `snap` gets the thinned trace (2 to 100 fixes) and resolves the
 * snapped route, or null when there is none. It never rejects.
 */
export type RouteSnapper = { snap(trace: readonly Position[]): Promise<SnappedRoute | null> };

const baseUrl = "https://router.project-osrm.org";
const timeoutMs = 12_000;
/** OSRM's public server refuses a longer trace (routePath.ts MAX_TRACE_POINTS). */
const maxTracePoints = 100;
/** Snapped routes kept, oldest dropped first (ROUTE_CACHE_LIMIT). */
const cacheSize = 32;

/** The demo server's usage policy asks clients to identify themselves (ROUTE_REQUEST_HEADERS). */
const headers = { "User-Agent": "Wayborne/1.0.0 (com.wayborne.mobile)" };

/** `lon,lat;lon,lat` at six decimals, the coordinate list OSRM takes (formatTraceCoordinates). */
function traceKey(points: readonly Position[]) {
  return points
    .map(({ latitude, longitude }) => `${longitude.toFixed(6)},${latitude.toFixed(6)}`)
    .join(";");
}

/** A GeoJSON LineString's positions, `[longitude, latitude]`. Any position out of range fails it. */
const lineString = z
  .object({ coordinates: z.array(z.tuple([z.number(), z.number()], z.unknown())) })
  .transform(({ coordinates }, context) => {
    const points = coordinates.map(([longitude, latitude]) => toPosition(latitude, longitude));
    if (points.every((point) => point !== null)) return points;
    context.addIssue({ code: "custom", message: "A position is out of range." });
    return z.NEVER;
  });

/**
 * A `/match` answer: its matchings joined end to end, dropping a point repeated across a join, so
 * a recording gap is crossed in a straight hop (collectMatchedGeometry).
 */
const matchAnswer = z
  .object({ matchings: z.array(z.object({ geometry: lineString })) })
  .transform(({ matchings }) =>
    matchings.reduce<Position[]>((line, { geometry }) => {
      const tail = line.at(-1);
      const head = geometry[0];
      const repeats =
        tail !== undefined &&
        head !== undefined &&
        tail.latitude === head.latitude &&
        tail.longitude === head.longitude;
      return [...line, ...(repeats ? geometry.slice(1) : geometry)];
    }, []),
  );

/** A `/route` answer: its first route's geometry (collectRoutedGeometry). */
const routeAnswer = z
  .object({ routes: z.tuple([z.object({ geometry: lineString })], z.unknown()) })
  .transform(({ routes }) => routes[0].geometry);

/**
 * One OSRM request with the legacy 12 s timeout. Resolves the parsed points, or null on any
 * failure. "Could not match" comes back as HTTP 400 with a coded body, an ordinary answer for a
 * sparse drive, so the body is read before the status (requestOsrm).
 */
async function requestOsrm(path: string, answer: z.ZodType<Position[]>) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${baseUrl}${path}`, { headers, signal: controller.signal });
    const body: unknown = await response.json().catch(() => null);
    const parsed = answer.safeParse(body);
    if (parsed.success && parsed.data.length >= 2) return parsed.data;
    if (!z.object({ code: z.string() }).safeParse(body).success)
      console.warn(`Route snap failed: OSRM returned HTTP ${response.status}`);
    return null;
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "AbortError";
    console.warn(`Route snap failed: ${timedOut ? "request timed out" : String(error)}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The real snapper: map matching first, then the road route between the trace's two ends when
 * matching found nothing (routeService.ts snapTrace).
 */
export const osrmRouteSnapper: RouteSnapper = {
  async snap(trace) {
    const matched = await requestOsrm(
      `/match/v1/driving/${traceKey(trace)}?geometries=geojson&overview=full&tidy=true`,
      matchAnswer,
    );
    if (matched) return { kind: "snapped", source: "matched", points: matched };
    const ends = [trace[0], trace.at(-1)].filter((point) => point !== undefined);
    const routed = await requestOsrm(
      `/route/v1/driving/${traceKey(ends)}?geometries=geojson&overview=full`,
      routeAnswer,
    );
    return routed ? { kind: "snapped", source: "routed", points: routed } : null;
  },
};

/**
 * The one route snapping store: the snapper in use and the snapped routes found so far by trace,
 * newest last. A trip's fixes never change, so a success is kept for the app's life and a failure
 * is asked again next time (getSnappedRouteCached). Only this module writes it.
 */
const useRouteSnapStore = create<{
  snapper: RouteSnapper;
  snapped: ReadonlyMap<string, SnappedRoute>;
}>(() => ({ snapper: osrmRouteSnapper, snapped: new Map() }));

/**
 * The snapped route for a trip's recorded fixes, or null when there is none: fewer than two fixes
 * after thinning, or the snapper found nothing. The trip map asks once when it opens.
 */
export async function snapRoute(points: readonly Position[]) {
  const trace = thinRoute(points, maxTracePoints);
  if (trace.length < 2) return null;
  const key = traceKey(trace);
  const { snapper, snapped } = useRouteSnapStore.getState();
  const cached = snapped.get(key);
  if (cached) return cached;
  const route = await snapper.snap(trace);
  const current = useRouteSnapStore.getState();
  if (route && current.snapper === snapper) {
    const next = new Map(current.snapped);
    next.delete(key);
    next.set(key, route);
    for (const oldest of next.keys()) {
      if (next.size <= cacheSize) break;
      next.delete(oldest);
    }
    useRouteSnapStore.setState({ snapped: next });
  }
  return route;
}

/**
 * Replaces the snapper, such as with a replayed drive's own route, until the next replacement,
 * and forgets the routes the last one found. The development feature calls it with each replay.
 */
export function replaceRouteSnapper(snapper: RouteSnapper) {
  useRouteSnapStore.setState({ snapper, snapped: new Map() });
}
