import type { TroubleCode } from "@/features/adapter";
import { troubleCodeDescriptions } from "./troubleCodeDescriptions";
import { troubleCodeNotes } from "./troubleCodeNotes";

/** How soon a code needs a mechanic: "Fix soon", "Get it checked" or "Low priority" on the sheet. */
export type Severity = "high" | "medium" | "low";

/** A hand-written note: a title, a plain-language meaning, likely parts most common first, a severity. */
export type TroubleCodeNote = {
  title: string;
  meaning: string;
  parts: readonly string[];
  severity: Severity;
};

/** What the app says about a code. Codes without a note have no parts and an unknown severity. */
export type CodeExplanation = Omit<TroubleCodeNote, "severity"> & {
  severity: Severity | "unknown";
};

/** The area of a powertrain code by its third character (legacy troubleCodes.ts POWERTRAIN_AREAS). */
const powertrainAreas: Readonly<Record<string, string>> = {
  "0": "Fuel, air and emissions",
  "1": "Fuel and air metering",
  "2": "Fuel and air metering",
  "3": "Ignition or misfire",
  "4": "Emission controls",
  "5": "Speed, idle and inputs",
  "6": "Engine computer and outputs",
  "7": "Transmission",
  "8": "Transmission",
  "9": "Transmission",
  A: "Hybrid system",
};

/** The system each code letter belongs to (legacy SYSTEMS), for codes with no better name. */
const systems: Readonly<Record<string, string>> = {
  P: "Engine & transmission",
  C: "Chassis (brakes, steering, suspension)",
  B: "Body (airbags, locks, lights, climate)",
  U: "Vehicle network",
};

/** The oxygen sensor family P0130 to P0167: six codes per sensor position (legacy O2_POSITIONS). */
const oxygenPositions = [
  { base: 130, bank: 1, sensor: 1 },
  { base: 136, bank: 1, sensor: 2 },
  { base: 142, bank: 1, sensor: 3 },
  { base: 150, bank: 2, sensor: 1 },
  { base: 156, bank: 2, sensor: 2 },
  { base: 162, bank: 2, sensor: 3 },
] as const;

/** The six faults of one oxygen sensor position, in code order (legacy O2_FAULTS). */
const oxygenFaults = [
  ["circuit", "The oxygen sensor signal is missing or invalid."],
  ["circuit low voltage", "The oxygen sensor signal is stuck low."],
  ["circuit high voltage", "The oxygen sensor signal is stuck high."],
  ["slow response", "The oxygen sensor is reacting slowly, a normal sign of an aging sensor."],
  ["no activity", "The oxygen sensor isn't switching at all."],
  [
    "heater circuit",
    "The oxygen sensor's built-in heater isn't working, so it takes longer to start reading after a cold start.",
  ],
] as const;

/**
 * Whether a car maker defines the code: P1xxx and P30xx to P33xx, and B, C or U codes without a
 * leading 0. The same number means different things on different makes (legacy isManufacturerSpecific).
 */
function isMakerCode(code: string) {
  const [letter, first, second = ""] = code;
  if (letter === "P") return first === "1" || (first === "3" && "0123".includes(second));
  return first !== "0";
}

/** The cylinder a numbered code names, 1 to 12, or null (legacy cylinderFromCode). */
function cylinderOf(code: string, base: number) {
  const value = Number.parseInt(code.slice(1), 10) - base;
  return Number.isInteger(value) && value >= 1 && value <= 12 ? value : null;
}

/**
 * A note for the numbered families that have no hand-written one: random and per-cylinder
 * misfires, injector circuits, ignition coils, and oxygen sensors (legacy describePattern).
 */
function familyNote(code: string): TroubleCodeNote | null {
  if (!code.startsWith("P0")) return null;
  if (code === "P0300")
    return {
      title: "Random/multiple cylinder misfire",
      meaning:
        "More than one cylinder is misfiring. A flashing check-engine light means the misfire is bad enough to damage the catalytic converter.",
      parts: ["Spark plugs", "Ignition coils", "Vacuum leak", "Low fuel pressure"],
      severity: "high",
    };
  const misfire = /^P03(0[1-9]|1[0-2])$/.test(code) ? cylinderOf(code, 300) : null;
  if (misfire !== null)
    return {
      title: `Cylinder ${misfire} misfire`,
      meaning: `Cylinder ${misfire} isn't firing properly, so the engine may shake or lose power. A flashing check-engine light means the misfire is bad enough to damage the catalytic converter.`,
      parts: [
        `Spark plug (cylinder ${misfire})`,
        `Ignition coil (cylinder ${misfire})`,
        `Fuel injector (cylinder ${misfire})`,
      ],
      severity: "high",
    };
  const injector = /^P02(0[1-9]|1[0-2])$/.test(code) ? cylinderOf(code, 200) : null;
  if (injector !== null)
    return {
      title: `Cylinder ${injector} injector circuit`,
      meaning: `The engine computer can't drive the fuel injector for cylinder ${injector}.`,
      parts: [`Fuel injector (cylinder ${injector})`, "Injector connector or wiring"],
      severity: "medium",
    };
  const coil = /^P03(5[1-9]|6[0-2])$/.test(code) ? cylinderOf(code, 350) : null;
  if (coil !== null) {
    const letter = String.fromCharCode(64 + coil);
    return {
      title: `Ignition coil ${letter} circuit`,
      meaning: `The engine computer can't drive ignition coil ${letter} (usually cylinder ${coil}), which will cause a misfire.`,
      parts: [`Ignition coil (cylinder ${coil})`, "Coil connector or wiring"],
      severity: "medium",
    };
  }
  const number = Number.parseInt(code.slice(2), 10);
  const position = oxygenPositions.find(
    ({ base }) => number >= base && number < base + oxygenFaults.length,
  );
  const fault = position ? oxygenFaults[number - position.base] : undefined;
  if (!position || !fault || !/^P01[3-6]\d$/.test(code)) return null;
  const [name, meaning] = fault;
  const where =
    position.sensor === 1
      ? "upstream, before the catalytic converter"
      : "downstream, after the catalytic converter";
  return {
    title: `Oxygen sensor ${name} (bank ${position.bank}, sensor ${position.sensor})`,
    meaning: `${meaning} This is the ${where} sensor.`,
    parts: [
      `Oxygen sensor (bank ${position.bank}, sensor ${position.sensor})`,
      "Oxygen sensor wiring",
    ],
    severity: position.sensor === 1 ? "medium" : "low",
  };
}

/**
 * Explains a code with the legacy app's rules and wording (troubleCodes.ts explainTroubleCode),
 * first match wins: its hand-written note; a numbered family's note; for a generic code, the
 * vendored SAE J2012 description with no repair guidance; for a maker's code, a plain statement
 * that it is one; otherwise its area, or its system outside the powertrain.
 */
function explainCode(code: TroubleCode): CodeExplanation {
  const note = troubleCodeNotes[code] ?? familyNote(code);
  if (note) return note;
  const reference = isMakerCode(code) ? undefined : troubleCodeDescriptions[code];
  if (reference !== undefined)
    return {
      title: reference,
      meaning:
        "This is the standard description for this code. Wayborne doesn't have repair guidance for it yet, so a repair manual or mechanic can tell you what usually fixes it.",
      parts: [],
      severity: "unknown",
    };
  if (isMakerCode(code))
    return {
      title: "Manufacturer-specific code",
      meaning:
        "This code is defined by your car's maker, and means different things on different brands. A dealer or a scan tool with your make's definitions can tell you exactly what it is.",
      parts: [],
      severity: "unknown",
    };
  const [letter = ""] = code;
  const area = letter === "P" ? powertrainAreas[code[2] ?? ""] : undefined;
  return {
    title: `${area ?? systems[letter] ?? "Unknown system"} fault`,
    meaning:
      "Wayborne doesn't have a description for this code yet. It's a standard code, so any repair manual or parts store can look it up.",
    parts: [],
    severity: "unknown",
  };
}

const severityOrder = { high: 0, medium: 1, low: 2, unknown: 3 } as const;

/** Codes most urgent first, then by code, so the one that matters most is read first (legacy compareTroubleCodeSeverity). */
export function bySeverity<T extends { code: TroubleCode }>(codes: readonly T[]) {
  return codes
    .map((found) => ({ found, explanation: explainCode(found.code) }))
    .sort(
      (left, right) =>
        severityOrder[left.explanation.severity] - severityOrder[right.explanation.severity] ||
        left.found.code.localeCompare(right.found.code),
    );
}
