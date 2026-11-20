import { isUnsafeTurning, type TurningForce } from "@/features/score";
import type { ClockTime } from "@/lib/clock";
import type { DriveEvent } from "./lifecycle";

/*
 * The unsafe-turning detector as a pure decision, ported from services/loggingService.ts
 * checkAndLogUnsafeTurning. The recorder runs it on every motion reading while a trip records
 * (10 Hz), and resets `inTurn` to false whenever recording starts or resumes, as the legacy
 * session reset isUnsafeTurningActive.
 */

/** Whether the previous reading was over the threshold, and the record to write, if any. */
type TurningStep = { inTurn: boolean; turn: DriveEvent | null };

/**
 * One reading of the 10 Hz check: a reading over the threshold right after one that was not
 * writes one standalone record; further readings in the same turn write nothing; a reading at
 * or under it ends the turn. Preserved oddities: the threshold is compared with the raw m/s²
 * value it calls g, and the phone's orientation decides which axes see the turn.
 */
export function checkTurning(inTurn: boolean, force: TurningForce, at: ClockTime): TurningStep {
  if (!isUnsafeTurning(force)) return { inTurn: false, turn: null };
  if (inTurn) return { inTurn, turn: null };
  return { inTurn: true, turn: { kind: "unsafe-turn", at, force } };
}
