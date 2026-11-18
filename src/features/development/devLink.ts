import { startAdapterSession } from "@/features/adapter";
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
 * (default 0), and `fault=connection-drops&faultAt=<drive second>`.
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
  if (speed === null || speed === 0 || startSecond === null)
    return { ok: false, problem: "speed must be a positive number and start a number >= 0." };
  const faultName = query.get("fault");
  let fault: Fault | null = null;
  if (faultName === "connection-drops") {
    const atSecond = numberParam(query, "faultAt", -1);
    if (atSecond === null || atSecond < 0)
      return { ok: false, problem: "fault=connection-drops needs faultAt=<drive second>." };
    fault = { name: faultName, atSecond };
  } else if (faultName !== null)
    return { ok: false, problem: `fault must be connection-drops. Got "${faultName}".` };
  return { ok: true, replay: { drive: drives[name].timeline, speed, startSecond, fault } };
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
