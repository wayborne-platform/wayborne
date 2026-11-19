import type { TroubleCode } from "@/features/adapter";
import { troubleCodeDescriptions } from "./troubleCodeDescriptions";

/** What the app says about a code: a one-line title and a plain-language meaning. */
export type CodeExplanation = { title: string; meaning: string };

/** The system each code letter belongs to (legacy troubleCodes.ts SYSTEMS). */
const systems: Readonly<Record<string, string>> = {
  P: "Engine & transmission",
  C: "Chassis (brakes, steering, suspension)",
  B: "Body (airbags, locks, lights, climate)",
  U: "Vehicle network",
};

/** The area of a powertrain code by its third character (legacy POWERTRAIN_AREAS). */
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

/**
 * Whether a car maker defines the code: P1xxx and P30xx to P33xx, and B, C or U codes without a
 * leading 0. The same number means different things on different makes.
 */
function isMakerCode(code: TroubleCode) {
  const [letter, first, second = ""] = code;
  if (letter === "P") return first === "1" || (first === "3" && "0123".includes(second));
  return first !== "0";
}

/**
 * Explains a code with the legacy app's wording (troubleCodes.ts explainTroubleCode, without its
 * hand-written repair table): a generic code in the vendored SAE J2012 data set is titled with
 * its standard description; a maker's code says so rather than guessing; any other code is named
 * by its area, or its system outside the powertrain.
 */
export function explainCode(code: TroubleCode): CodeExplanation {
  const description = isMakerCode(code) ? undefined : troubleCodeDescriptions[code];
  if (description !== undefined)
    return {
      title: description,
      meaning:
        "This is the standard description for this code. Wayborne doesn't have repair guidance for it yet, so a repair manual or mechanic can tell you what usually fixes it.",
    };
  if (isMakerCode(code))
    return {
      title: "Manufacturer-specific code",
      meaning:
        "This code is defined by your car's maker, and means different things on different brands. A dealer or a scan tool with your make's definitions can tell you exactly what it is.",
    };
  const [letter = ""] = code;
  const area = letter === "P" ? powertrainAreas[code[2] ?? ""] : undefined;
  return {
    title: `${area ?? systems[letter] ?? "Unknown system"} fault`,
    meaning:
      "Wayborne doesn't have a description for this code yet. It's a standard code, so any repair manual or parts store can look it up.",
  };
}
