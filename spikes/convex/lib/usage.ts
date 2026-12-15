// The local backend's own per-call usage numbers. Every function completion in the backend's log
// stream (GET /api/stream_function_logs, the feed the dashboard and `convex logs` read) carries
// `usageStats`: databaseIoReadBytes, databaseIoWriteBytes, databaseWriteIndexRows,
// storageReadBytes, storageWriteBytes, and more. These are measured by the backend, not computed.
import { readFileSync } from "node:fs";
import path from "node:path";
import { convexUrl } from "./client.ts";

export type Usage = {
  databaseIoReadBytes: number;
  databaseIoWriteBytes: number;
  databaseReadDocuments: number;
  databaseWriteDocuments: number;
  databaseWriteIndexRows: number;
  storageReadBytes: number;
  storageWriteBytes: number;
  networkEgressBytes: number;
};
type Entry = { kind: string; identifier?: string; udfType?: string; usageStats?: Usage; returnBytes?: number };

const adminKey = (
  JSON.parse(readFileSync(path.join(import.meta.dirname, "../.convex/local/default/config.json"), "utf8")) as { adminKey: string }
).adminKey;

async function stream(cursor: number) {
  const response = await fetch(`${convexUrl}/api/stream_function_logs?cursor=${cursor}`, {
    headers: { Authorization: `Convex ${adminKey}` },
  });
  return (await response.json()) as { entries: Entry[]; newCursor: number };
}

/**
 * The log cursor now. Call before the calls you want to measure. The cursor is the backend's
 * clock in milliseconds; asking with a cursor that has nothing after it long-polls for about 60 s,
 * so this takes the wall clock instead of asking.
 */
export async function logCursor() {
  return Date.now() - 1;
}

/**
 * The completions after `cursor` for function `identifier` (like "trips:upload"), waiting until
 * `count` have arrived. Returns them and the next cursor.
 */
export async function completions(cursor: number, identifier: string, count: number) {
  const found: (Usage & { returnBytes: number })[] = [];
  let next = cursor;
  for (let tries = 0; found.length < count && tries < 50; tries += 1) {
    const { entries, newCursor } = await stream(next);
    next = newCursor;
    for (const e of entries)
      if (e.kind === "Completion" && e.identifier === identifier && e.usageStats)
        found.push({ ...e.usageStats, returnBytes: e.returnBytes ?? 0 });
    if (found.length < count) await new Promise((r) => setTimeout(r, 100));
  }
  if (found.length < count) throw new Error(`Only ${found.length} of ${count} ${identifier} completions logged.`);
  return { found, cursor: next };
}

export const sum = (rows: readonly Usage[], key: keyof Usage) => rows.reduce((s, r) => s + r[key], 0);
export const mean = (rows: readonly Usage[], key: keyof Usage) => sum(rows, key) / rows.length;
