// Q2. The codec: compressed size of the fixture drive and generated 1, 2 and 8 hour drives,
// encode and decode time, and peak memory, under Node. Run: pnpm q2
//
// Each drive is measured in four forms:
//   raw      positions as full doubles, as the phone stores them today. The codec stays lossless
//            and falls back to float64 columns for positions.
//   q7/q6/q5 positions rounded to 7, 6 or 5 decimal places before they are stored (what a phone
//            that quantises at record time would hold). The codec is lossless on them too.
// Every form is decoded and compared field by field with what went in.
import { execFileSync } from "node:child_process";
import { brotliCompressSync, constants, deflateRawSync, gzipSync } from "node:zlib";
import { deflateSync } from "fflate";
import { bodyOf, decodeTrip, encodeTrip, quantisePositions } from "./lib/codec.ts";
import { fixtureTrip, generatedTrip } from "./lib/drives.ts";
import { differences } from "./lib/score.ts";
import type { TripRows } from "./lib/rows.ts";

const drives: [string, () => TripRows][] = [
  ["fixture (4 min)", fixtureTrip],
  ["generated 1 h", () => generatedTrip(1, 1)],
  ["generated 2 h", () => generatedTrip(2, 2)],
  ["generated 8 h", () => generatedTrip(8, 8)],
];

function time(fn: () => unknown, runs: number) {
  fn();
  const times: number[] = [];
  for (let i = 0; i < runs; i += 1) {
    const start = performance.now();
    fn();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  return times[Math.floor(times.length / 2)]!;
}

const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;
const lines: string[] = [];
for (const [name, build] of drives) {
  const raw = build();
  const hours = (raw.samples.at(-1)!.at - raw.samples[0]!.at) / 3_600_000;
  const located = raw.samples.filter((s) => s.latitude !== null).length;
  console.log(
    `\n${name}: ${raw.samples.length} samples written (${located} with a fix), ${raw.events.length} events, ${hours.toFixed(2)} h`,
  );
  const oldShape = gzipSync(JSON.stringify(raw.samples));
  console.log(`  old shape, JSON object per sample, gzip: ${kb(oldShape.length)}`);
  for (const [form, rows] of [
    ["raw", raw],
    ["q7", quantisePositions(raw, 7)],
    ["q6", quantisePositions(raw, 6)],
    ["q5", quantisePositions(raw, 5)],
  ] as const) {
    const file = encodeTrip(rows);
    const back = decodeTrip(file);
    const diff = differences({ samples: rows.samples, events: rows.events }, back);
    const perHour = file.length / hours;
    const runs = rows.samples.length > 20_000 ? 3 : 7;
    const encodeMs = time(() => encodeTrip(rows), runs);
    const decodeMs = time(() => decodeTrip(file), runs);
    const line = `  ${form}: ${kb(file.length)} (${kb(perHour)} per hour), encode ${encodeMs.toFixed(1)} ms, decode ${decodeMs.toFixed(1)} ms, round trip ${diff.length === 0 ? "exact" : `DIFFERS (${diff.length}: ${diff[0]})`}`;
    console.log(line);
    lines.push(`${name}\t${form}\t${file.length}\t${perHour.toFixed(0)}\t${encodeMs.toFixed(1)}\t${decodeMs.toFixed(1)}\t${diff.length}`);
  }
  // The same q6 body through other compressors, for comparison (Node's native zlib, not for the phone).
  const body = bodyOf(encodeTrip(quantisePositions(raw, 6)));
  console.log(
    `  q6 body uncompressed: ${kb(body.length)}; fflate deflate 9: ${kb(deflateSync(body, { level: 9 }).length)}; node zlib deflateRaw 9: ${kb(deflateRawSync(body, { level: 9 }).length)}; node brotli 11: ${kb(brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length)}`,
  );
}

console.log("\nPeak memory, each in a fresh process (see q2-memory.ts):");
for (const [hours, seed] of [[1, 1], [2, 2], [8, 8]] as const) {
  const out = execFileSync(
    process.execPath,
    ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "--expose-gc", "--import", "./lib/register.mjs", "q2-memory.ts", String(hours), String(seed)],
    { cwd: import.meta.dirname, encoding: "utf8" },
  );
  console.log(`  ${out.trim()}`);
}
