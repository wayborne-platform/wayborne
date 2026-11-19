import { startAdapterSession } from "@/features/adapter";
import { acceleratedClock, isClockTime } from "@/lib/clock";
import { type DriveName, drives } from "../../../fixtures/drives";
import { createReplayTransport, type Fault, type Replay } from "./replayTransport";

/** The link path this file answers, after the scheme: `dev/scenario?<query>`. */
const devScenarioPath = /^(?:[a-z][a-z0-9+.-]*:\/\/)?\/?dev\/scenario\/?(?:\?(.*))?$/i;

type Parsed = { ok: true; replay: Replay } | { ok: false; problem: string };

function isDriveName(name: string): name is DriveName {
  return Object.hasOwn(drives, name);
}

/** Reads a non-negative number parameter, or the fallback when it is absent. Null when it is not a number. */
function numberParam(query: URLSearchParams, key: string, fallback: number) {
  const text = query.get(key);
  if (text === null) return fallback;
  const value = Number(text);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

/**
 * Parses the query of a dev scenario link:
 * `drive=<name>` (required), `speed=<times real time>` (default 1), `start=<drive second>`
 * (default 0), `fault=connection-drops&faultAt=<drive second>`, and `clockFrom=<epoch ms>`.
 * Without `clockFrom` the drive starts at `start` when the adapter connects. With it, the sped-up
 * clock reads `clockFrom` at wall time `clockFrom` and the drive is at `start` then, so links with
 * the same `speed`, `start` and `clockFrom` replay one drive on one timeline, even across an app
 * relaunch: a second link finds the car where it has got to.
 */
function parseQuery(query: URLSearchParams): Parsed {
  const name = query.get("drive") ?? "";
  if (!isDriveName(name))
    return {
      ok: false,
      problem: `drive must be one of ${Object.keys(drives).join(", ")}. Got "${name}".`,
    };
  const speed = numberParam(query, "speed", 1);
  const startSecond = numberParam(query, "start", 0);
  const clockFrom = numberParam(query, "clockFrom", Date.now());
  if (speed === null || speed === 0 || startSecond === null || clockFrom === null)
    return {
      ok: false,
      problem: "speed must be a positive number, and start and clockFrom numbers >= 0.",
    };
  const faultName = query.get("fault");
  let fault: Fault | null = null;
  if (faultName === "connection-drops") {
    const atSecond = numberParam(query, "faultAt", -1);
    if (atSecond === null || atSecond < 0)
      return { ok: false, problem: "fault=connection-drops needs faultAt=<drive second>." };
    fault = { name: faultName, atSecond };
  } else if (faultName !== null)
    return { ok: false, problem: `fault must be connection-drops. Got "${faultName}".` };
  return {
    ok: true,
    replay: {
      drive: drives[name].timeline,
      clock: acceleratedClock(speed, clockFrom),
      startSecond,
      startAt: query.has("clockFrom") && isClockTime(clockFrom) ? clockFrom : null,
      fault,
    },
  };
}

/**
 * Handles a dev scenario link such as
 * `wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=1&start=30&fault=connection-drops&faultAt=45`:
 * starts the adapter session on a replay of that drive and returns "/live" to show it.
 * Returns null for any other link. A malformed dev link starts nothing and warns.
 */
export function openDevLink(url: string) {
  const match = devScenarioPath.exec(url);
  if (!match) return null;
  const parsed = parseQuery(new URLSearchParams(match[1] ?? ""));
  if (parsed.ok) startAdapterSession(createReplayTransport(parsed.replay));
  else console.warn(`Dev link ignored: ${parsed.problem}`);
  return "/live";
}
