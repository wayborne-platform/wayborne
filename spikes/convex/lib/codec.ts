// The trip file: a trip's sample and event rows as columns of whole numbers, each stored as the
// change from the one before, compressed with DEFLATE (fflate, pure JS).
//
// Layout of version 1:
//   byte 0           format version (1)
//   varint           sample count
//   varint           event count
//   rest             DEFLATE (raw, RFC 1951) of the body
// The counts sit outside the compressed body so a decoder can refuse an oversized file and bound
// how far it inflates before it inflates anything.
//
// Body: one column after another. A nullable column starts with presence runs (alternating
// absent and present counts, starting with absent), then holds values only for present rows.
// Each numeric column starts with a mode byte:
//   mode 0  whole numbers: `toInt` each value, zigzag varint of the change from the previous one
//   mode 1  float64: the raw bits XOR the previous value's bits, written byte plane by byte plane
// The encoder picks mode 0 only when `fromInt(toInt(v))` gives back exactly `v` (Object.is) for
// every value in the column, and otherwise falls back to mode 1. So the file is always lossless:
// a decoded trip is the stored trip, bit for bit, whatever the phone stored.
//
// The one deliberate exception is `lossyPositionDigits`, which forces positions to that many
// decimal places. It exists only to measure what rounding does; the app should not use it.
import { deflateSync, inflateSync } from "fflate";
import { eventKinds, type EventRow, type SampleRow, type TripRows } from "./rows.ts";

export const formatVersion = 1;
/** The most rows a file may declare. 200,000 samples is 55 hours at one a second. */
export const maxSamples = 200_000;
export const maxEvents = 50_000;
/** Upper bound on body bytes per row: 9 columns at 10 varint bytes, 8 float bytes, and runs. */
const maxBodyBytesPerRow = 128;

/** How a column turns values into whole numbers and back. */
type Scale = { toInt: (value: number) => number; fromInt: (int: number) => number };

const whole: Scale = { toInt: (v) => v, fromInt: (k) => k };
const scaled = (factor: number): Scale => ({
  toInt: (v) => Math.round(v * factor),
  fromInt: (k) => k / factor,
});
/** PID 11: the app stores byte * 100 / 255 (src/features/adapter/obd.ts:105). */
const throttleByte: Scale = {
  toInt: (v) => Math.round((v * 255) / 100),
  fromInt: (k) => (k * 100) / 255,
};
/** PID 0C: (256a + b) / 4, a multiple of 0.25 (obd.ts:102). */
const rpmQuarter = scaled(4);
/** toTurningForce rounds to 0.001 (src/features/score/units.ts toTurningForce). */
const thousandths = scaled(1000);

export type EncodeOptions = { lossyPositionDigits?: number; level?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 };

class Writer {
  bytes = new Uint8Array(1024);
  length = 0;
  private ensure(extra: number) {
    if (this.length + extra <= this.bytes.length) return;
    const next = new Uint8Array(Math.max(this.bytes.length * 2, this.length + extra));
    next.set(this.bytes.subarray(0, this.length));
    this.bytes = next;
  }
  byte(value: number) {
    this.ensure(1);
    this.bytes[this.length++] = value;
  }
  /** Unsigned varint of a safe integer, with arithmetic so values past 2^32 work. */
  varint(value: number) {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error(`Cannot varint ${value}.`);
    this.ensure(10);
    let rest = value;
    while (rest >= 0x80) {
      this.bytes[this.length++] = (rest % 0x80) | 0x80;
      rest = Math.floor(rest / 0x80);
    }
    this.bytes[this.length++] = rest;
  }
  signed(value: number) {
    this.varint(value >= 0 ? value * 2 : -value * 2 - 1);
  }
  raw(bytes: Uint8Array) {
    this.ensure(bytes.length);
    this.bytes.set(bytes, this.length);
    this.length += bytes.length;
  }
  done() {
    return this.bytes.slice(0, this.length);
  }
}

class Reader {
  offset = 0;
  private readonly bytes: Uint8Array;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }
  byte() {
    if (this.offset >= this.bytes.length) throw new Error("The trip file ends early.");
    return this.bytes[this.offset++]!;
  }
  varint() {
    let value = 0;
    let factor = 1;
    for (;;) {
      const next = this.byte();
      value += (next & 0x7f) * factor;
      if (next < 0x80) return value;
      factor *= 0x80;
      if (factor > 2 ** 63) throw new Error("A varint in the trip file is too long.");
    }
  }
  signed() {
    const zigzag = this.varint();
    return zigzag % 2 === 0 ? zigzag / 2 : -(zigzag + 1) / 2;
  }
  raw(length: number) {
    if (this.offset + length > this.bytes.length) throw new Error("The trip file ends early.");
    const slice = this.bytes.subarray(this.offset, this.offset + length);
    this.offset += length;
    return slice;
  }
}

function writePresence(out: Writer, present: readonly boolean[]) {
  let current = false;
  let run = 0;
  for (const value of present) {
    if (value === current) run += 1;
    else {
      out.varint(run);
      current = value;
      run = 1;
    }
  }
  out.varint(run);
}

function readPresence(input: Reader, count: number) {
  const present: boolean[] = [];
  let current = false;
  // The writer always writes at least one run (an empty column is one run of 0).
  do {
    const run = input.varint();
    if (present.length + run > count) throw new Error("Presence runs overrun the rows.");
    for (let i = 0; i < run; i += 1) present.push(current);
    current = !current;
  } while (present.length < count);
  return present;
}

function writeNumbers(out: Writer, values: readonly number[], scale: Scale, lossy = false) {
  const exact = lossy || values.every((v) => Object.is(scale.fromInt(scale.toInt(v)), v) && Number.isSafeInteger(scale.toInt(v)));
  if (exact) {
    out.byte(0);
    let previous = 0;
    for (const value of values) {
      const int = scale.toInt(value);
      out.signed(int - previous);
      previous = int;
    }
    return;
  }
  out.byte(1);
  // XOR each value's 64 bits with the previous value's, as two 32-bit halves (no BigInt, so it
  // runs on engines without BigInt typed arrays). Little-endian, as every phone CPU is.
  const doubles = new Float64Array(values);
  const halves = new Uint32Array(doubles.buffer);
  for (let i = halves.length - 1; i >= 2; i -= 1) halves[i] = (halves[i]! ^ halves[i - 2]!) >>> 0;
  const bytes = new Uint8Array(doubles.buffer);
  // Byte planes, most significant first, so the slowly changing sign and exponent bytes sit together.
  for (let plane = 7; plane >= 0; plane -= 1)
    for (let i = 0; i < values.length; i += 1) out.byte(bytes[i * 8 + plane]!);
}

function readNumbers(input: Reader, count: number, scale: Scale) {
  const mode = input.byte();
  if (mode === 0) {
    const values: number[] = [];
    let previous = 0;
    for (let i = 0; i < count; i += 1) {
      previous += input.signed();
      values.push(scale.fromInt(previous));
    }
    return values;
  }
  if (mode !== 1) throw new Error(`Unknown column mode ${mode}.`);
  const bytes = new Uint8Array(count * 8);
  const planes = input.raw(count * 8);
  for (let plane = 7, k = 0; plane >= 0; plane -= 1)
    for (let i = 0; i < count; i += 1) bytes[i * 8 + plane] = planes[k++]!;
  const halves = new Uint32Array(bytes.buffer);
  for (let i = 2; i < halves.length; i += 1) halves[i] = (halves[i]! ^ halves[i - 2]!) >>> 0;
  return [...new Float64Array(bytes.buffer)];
}

/** A nullable column: presence runs, then the present values. */
function writeNullable(out: Writer, values: readonly (number | null)[], scale: Scale, lossy = false) {
  writePresence(out, values.map((v) => v !== null));
  writeNumbers(out, values.filter((v) => v !== null), scale, lossy);
}

function readNullable(input: Reader, count: number, scale: Scale) {
  const present = readPresence(input, count);
  const values = readNumbers(input, present.filter(Boolean).length, scale);
  let next = 0;
  return present.map((p) => (p ? values[next++]! : null));
}

/**
 * The decimal places positions are written with: the forced lossy digits, else the fewest from
 * 4 to 9 that give back every position exactly, else 7 (and the columns fall back to float64).
 */
function positionScale(rows: Pick<TripRows, "samples" | "events">, options: EncodeOptions) {
  if (options.lossyPositionDigits !== undefined)
    return { digits: options.lossyPositionDigits, scale: scaled(10 ** options.lossyPositionDigits), lossy: true };
  const values = [...rows.samples, ...rows.events].flatMap((r) =>
    r.latitude === null || r.longitude === null ? [] : [r.latitude, r.longitude],
  );
  for (let digits = 4; digits <= 9; digits += 1) {
    const scale = scaled(10 ** digits);
    if (values.every((v) => Object.is(scale.fromInt(scale.toInt(v)), v))) return { digits, scale, lossy: false };
  }
  return { digits: 7, scale: scaled(1e7), lossy: false };
}

/** Encodes a trip's rows as a version 1 trip file. */
export function encodeTrip(rows: Pick<TripRows, "samples" | "events">, options: EncodeOptions = {}) {
  const { samples, events } = rows;
  if (samples.length > maxSamples || events.length > maxEvents) throw new Error("Trip too large to encode.");
  const position = positionScale(rows, options);
  const body = new Writer();
  // Position digits used for mode 0 positions; the decoder needs the same scale.
  body.byte(position.digits);
  writeNumbers(body, samples.map((s) => s.at), whole);
  writeNumbers(body, samples.map((s) => s.speedKmh), whole);
  writeNumbers(body, samples.map((s) => s.rpm), rpmQuarter);
  writeNumbers(body, samples.map((s) => s.throttlePercent), throttleByte);
  writeNullable(body, samples.map((s) => s.latitude), position.scale, position.lossy);
  // Longitude is present exactly when latitude is (storage.ts CHECK), so it needs no runs.
  writeNumbers(body, samples.flatMap((s) => (s.longitude === null ? [] : [s.longitude])), position.scale, position.lossy);
  // A fix is measured before or near its sample: store how long before.
  writeNullable(body, samples.map((s) => (s.fixAt === null ? null : s.at - s.fixAt)), whole);
  writeNullable(body, samples.map((s) => s.speedLimitMph), whole);
  writeNullable(body, samples.map((s) => s.turningForce), thousandths);
  writeNumbers(body, events.map((e) => e.at), whole);
  for (const event of events) body.byte(eventKinds.indexOf(event.kind));
  writeNullable(body, events.map((e) => e.turningForce), thousandths);
  writeNullable(body, events.map((e) => e.latitude), position.scale, position.lossy);
  writeNumbers(body, events.flatMap((e) => (e.longitude === null ? [] : [e.longitude])), position.scale, position.lossy);
  const header = new Writer();
  header.byte(formatVersion);
  header.varint(samples.length);
  header.varint(events.length);
  header.raw(deflateSync(body.done(), { level: options.level ?? 9 }));
  return header.done();
}

/**
 * Decodes a trip file. Refuses an unknown version or declared counts over the caps, and never
 * inflates past the bound the declared counts allow.
 */
export function decodeTrip(file: Uint8Array): Pick<TripRows, "samples" | "events"> {
  const header = new Reader(file);
  const version = header.byte();
  if (version !== formatVersion) throw new Error(`Unknown trip file version ${version}.`);
  const sampleCount = header.varint();
  const eventCount = header.varint();
  if (sampleCount > maxSamples || eventCount > maxEvents) throw new Error("Trip file declares too many rows.");
  const bound = 64 + (sampleCount + eventCount) * maxBodyBytesPerRow;
  const out = new Uint8Array(bound);
  const inflated = inflateSync(file.subarray(header.offset), { out });
  // fflate returns a shorter view when the body fits; a body that would not fit throws or fills `out`.
  if (inflated.length >= bound) throw new Error("Trip file inflates past its bound.");
  const input = new Reader(inflated);
  const digits = input.byte();
  const position = scaled(10 ** digits);
  const at = readNumbers(input, sampleCount, whole);
  const speedKmh = readNumbers(input, sampleCount, whole);
  const rpm = readNumbers(input, sampleCount, rpmQuarter);
  const throttle = readNumbers(input, sampleCount, throttleByte);
  const latitude = readNullable(input, sampleCount, position);
  const longitudes = readNumbers(input, latitude.filter((v) => v !== null).length, position);
  const fixAgo = readNullable(input, sampleCount, whole);
  const limit = readNullable(input, sampleCount, whole);
  const turning = readNullable(input, sampleCount, thousandths);
  const eventAt = readNumbers(input, eventCount, whole);
  const kinds = Array.from({ length: eventCount }, () => {
    const kind = eventKinds[input.byte()];
    if (kind === undefined) throw new Error("Unknown event kind.");
    return kind;
  });
  const eventTurning = readNullable(input, eventCount, thousandths);
  const eventLatitude = readNullable(input, eventCount, position);
  const eventLongitudes = readNumbers(input, eventLatitude.filter((v) => v !== null).length, position);
  if (input.offset !== inflated.length) throw new Error("Trip file has trailing bytes.");
  let nextLongitude = 0;
  const samples = at.map((sampleAt, i): SampleRow => {
    const lat = latitude[i]!;
    const ago = fixAgo[i]!;
    return {
      at: sampleAt,
      speedKmh: speedKmh[i]!,
      rpm: rpm[i]!,
      throttlePercent: throttle[i]!,
      latitude: lat,
      longitude: lat === null ? null : eventOrSample(longitudes, nextLongitude++),
      fixAt: ago === null ? null : sampleAt - ago,
      speedLimitMph: limit[i]!,
      turningForce: turning[i]!,
    };
  });
  let nextEventLongitude = 0;
  const events = eventAt.map((eventAtValue, i): EventRow => {
    const lat = eventLatitude[i]!;
    return {
      at: eventAtValue,
      kind: kinds[i]!,
      turningForce: eventTurning[i]!,
      latitude: lat,
      longitude: lat === null ? null : eventOrSample(eventLongitudes, nextEventLongitude++),
    };
  });
  return { samples, events };
}

/** The inflated body of a trip file, for comparing compressors on the same bytes. */
export function bodyOf(file: Uint8Array) {
  const header = new Reader(file);
  header.byte();
  header.varint();
  header.varint();
  return inflateSync(file.subarray(header.offset));
}

function eventOrSample(values: readonly number[], index: number) {
  const value = values[index];
  if (value === undefined) throw new Error("Fewer longitudes than latitudes.");
  return value;
}

/** Rounds every position in a trip, as a phone that quantises at record time would store it. */
export function quantisePositions(rows: TripRows, digits: number): TripRows {
  const q = (v: number | null) => (v === null ? null : Math.round(v * 10 ** digits) / 10 ** digits);
  return {
    ...rows,
    samples: rows.samples.map((s) => ({ ...s, latitude: q(s.latitude), longitude: q(s.longitude) })),
    events: rows.events.map((e) => ({ ...e, latitude: q(e.latitude), longitude: q(e.longitude) })),
  };
}
