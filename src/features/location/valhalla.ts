import { z } from "zod";
import { distanceBetween, type Position } from "./geo";
import type { Fix } from "./source";
import { isPostedMph, type PostedLimit, type SpeedLimits, unknownLimit } from "./speedLimit";

/*
 * Posted limits from the public Valhalla server the legacy app used, with its request shapes,
 * timeout, trace rules, caches and acceptance rule (services/speedLimitService.ts). It sends the
 * driver's recent coordinates to that third-party server, as the legacy app does.
 */

const baseUrl = "https://valhalla1.openstreetmap.de";
const timeoutMs = 3_000;
/** Fixes in the trace sent to trace_attributes. */
const tracePoints = 6;
/** A gap longer than this in time or distance starts a new trace. */
const traceResetMs = 2 * 60_000;
const traceResetMetres = 2_000;
/** Entries kept in each answer cache, oldest dropped first. */
const cacheSize = 128;

/** The legacy client identification: OSM-hosted services identify clients by User-Agent. */
const headers = {
  "Content-Type": "application/json",
  "User-Agent": "Wayborne/1.0.0 (com.wayborne.mobile)",
  "X-Client-Id": "wayborne-mobile",
};

/** A matched road edge: its OSM way, and its limit when the acceptance rule took it. */
type Edge = { wayId: number | null; limit: PostedLimit };

/** A limit already in mph, accepted only as a multiple of 5 from 5 to 85 (normalizePostedMph). */
function fromMph(value: unknown): PostedLimit {
  return typeof value === "number" && isPostedMph(value)
    ? { kind: "known", mph: value }
    : unknownLimit;
}

/** A limit in km/h, accepted when it is within 1 mph of a multiple of 5 (normalizePostedKph). */
function fromKmh(value: unknown): PostedLimit {
  if (typeof value !== "number" || !Number.isFinite(value)) return unknownLimit;
  const mph = value * 0.621371;
  const posting = Math.round(mph / 5) * 5;
  return Math.abs(mph - posting) <= 1 ? fromMph(posting) : unknownLimit;
}

/** A number field, or null when it is absent or not a number (numberField). */
const optionalNumber = z
  .unknown()
  .transform((value) => (typeof value === "number" && Number.isFinite(value) ? value : null));

/** trace_attributes: the last matched edge, whose limit is in mph (lastTraceEdge). */
const traceAnswer = z
  .object({ edges: z.array(z.unknown()) })
  .transform(({ edges }): Edge | null => {
    const last = z
      .object({ way_id: optionalNumber, speed_limit: z.unknown() })
      .safeParse(edges.at(-1));
    return last.success ? { wayId: last.data.way_id, limit: fromMph(last.data.speed_limit) } : null;
  });

/** locate: the first edge at the first location, whose limit is in km/h (locateEdge). */
const locateAnswer = z
  .tuple(
    [z.object({ edges: z.tuple([z.object({ edge_info: z.unknown() })], z.unknown()) })],
    z.unknown(),
  )
  .transform(([{ edges }]): Edge => {
    const info = z
      .object({ way_id: optionalNumber, speed_limit: z.unknown() })
      .safeParse(edges[0].edge_info);
    return info.success
      ? { wayId: info.data.way_id, limit: fromKmh(info.data.speed_limit) }
      : { wayId: null, limit: unknownLimit };
  });

/** GET or POST with the legacy 3 s timeout, resolving the parsed JSON body. Rejects on any failure. */
async function request(url: string, init: RequestInit) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, headers, signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body: unknown = await response.json();
    return body;
  } finally {
    clearTimeout(timer);
  }
}

/** Moves `key` to the newest end of a cache and drops the oldest past the size (remember). */
function touch<K>(cache: Map<K, PostedLimit>, key: K, limit: PostedLimit) {
  cache.delete(key);
  cache.set(key, limit);
  for (const oldest of cache.keys()) {
    if (cache.size <= cacheSize) break;
    cache.delete(oldest);
  }
}

/** The fixes sent as the trace, newest last. */
type TracePoint = { position: Position; at: number };

let trace: TracePoint[] = [];
const limitsByWay = new Map<number, PostedLimit>();
const limitsByCoordinate = new Map<string, PostedLimit>();

const coordinateKey = ({ latitude, longitude }: Position) => `${latitude},${longitude}`;

/**
 * Adds a fix to the trace: an older or same-time fix is ignored, a gap over 2 minutes or 2 km
 * starts a new trace, a repeat of the newest point is not added, and only the newest 6 are kept
 * (appendTrace).
 */
function appendTrace({ position, at }: Fix) {
  const previous = trace.at(-1);
  if (previous && at <= previous.at) return;
  if (
    previous &&
    (at - previous.at > traceResetMs ||
      distanceBetween(previous.position, position) > traceResetMetres)
  )
    trace = [];
  const latest = trace.at(-1);
  if (
    !latest ||
    latest.position.latitude !== position.latitude ||
    latest.position.longitude !== position.longitude
  )
    trace = [...trace, { position, at }].slice(-tracePoints);
}

/** The road under one fix, by nearby-edge correlation, used before there is a trace (locate). */
async function locate({ position, accuracy, heading }: Fix) {
  const location = {
    lat: position.latitude,
    lon: position.longitude,
    radius: Math.min(100, Math.max(20, accuracy ?? 50)),
    ...(heading !== null && heading >= 0 && heading <= 360
      ? { heading, heading_tolerance: 45 }
      : {}),
  };
  const json = JSON.stringify({ locations: [location], costing: "auto", verbose: true });
  const answer = locateAnswer.safeParse(
    await request(`${baseUrl}/locate?json=${encodeURIComponent(json)}`, {}),
  );
  return answer.success ? answer.data : null;
}

/** The road at the end of the recent trace, by map matching (matchTrace). */
async function matchTrace() {
  const body = JSON.stringify({
    shape: trace.map(({ position }) => ({ lat: position.latitude, lon: position.longitude })),
    costing: "auto",
    shape_match: "map_snap",
    filters: { action: "include", attributes: ["edge.way_id", "edge.speed_limit"] },
    directions_options: { units: "miles" },
  });
  const answer = traceAnswer.safeParse(
    await request(`${baseUrl}/trace_attributes`, { method: "POST", body }),
  );
  return answer.success ? answer.data : null;
}

/**
 * The limit an edge gives: its own, else the one its way had before. A known limit is cached
 * under the way and the coordinate (remember).
 */
function remember(edge: Edge | null, position: Position): PostedLimit {
  if (edge === null) return unknownLimit;
  const cached = edge.wayId === null ? undefined : limitsByWay.get(edge.wayId);
  const limit = edge.limit.kind === "known" ? edge.limit : (cached ?? unknownLimit);
  if (limit.kind === "unknown") return limit;
  if (edge.wayId !== null) touch(limitsByWay, edge.wayId, limit);
  touch(limitsByCoordinate, coordinateKey(position), limit);
  return limit;
}

/**
 * The device's posted limits. A coordinate answered before is answered from the cache; otherwise
 * the fix joins the trace, which is matched with trace_attributes from two points on and located
 * with locate before. Any failure logs and resolves `unknown` (getSpeedLimit).
 */
export const valhallaLimits: SpeedLimits = {
  async limitAt(fix) {
    const cached = limitsByCoordinate.get(coordinateKey(fix.position));
    if (cached !== undefined) return cached;
    appendTrace(fix);
    try {
      return remember(trace.length >= 2 ? await matchTrace() : await locate(fix), fix.position);
    } catch (error) {
      const reason =
        error instanceof Error && error.name === "AbortError"
          ? "request timed out"
          : error instanceof Error
            ? error.message
            : String(error);
      console.warn(`Speed-limit lookup failed via Valhalla: ${reason}`);
      return unknownLimit;
    }
  },
};
