// Peak memory of one encode and one decode of a generated drive, positions rounded to 6 places.
// Run by q2-codec.ts in a fresh process: node --expose-gc --import ./lib/register.mjs q2-memory.ts <hours> <seed>
//
// Method: build the rows, collect garbage, read heap plus array-buffer bytes, run one step, read
// again. V8 has no synchronous peak counter, so the growth after a step is a lower bound on its
// peak: garbage made inside the step may be collected before it returns. Max RSS growth over the
// process's earlier peak (which building the drive set) is the other, coarser view.
import { decodeTrip, encodeTrip, quantisePositions } from "./lib/codec.ts";
import { generatedTrip } from "./lib/drives.ts";

const [hours, seed] = process.argv.slice(2).map(Number) as [number, number];
const rows = quantisePositions(generatedTrip(hours, seed), 6);
const gc = (globalThis as { gc?: () => void }).gc!;
const used = () => {
  const m = process.memoryUsage();
  return m.heapUsed + m.arrayBuffers;
};
gc();
const rssBefore = process.resourceUsage().maxRSS;
const base = used();
const file = encodeTrip(rows);
const afterEncode = used() - base;
gc();
const base2 = used();
const back = decodeTrip(file);
const afterDecode = used() - base2;
const rssAfter = process.resourceUsage().maxRSS;
console.log(
  `${hours} h (${rows.samples.length} samples): live growth after encode ${(afterEncode / 1048576).toFixed(1)} MB, after decode ${(afterDecode / 1048576).toFixed(1)} MB (decoded rows kept: ${back.samples.length}); max RSS grew ${((rssAfter - rssBefore) / 1024).toFixed(1)} MB over the process's earlier peak`,
);
