import type { Clock, ClockTime } from "@/lib/clock";
import type { CommandError, createChannel } from "./elm327";
import {
  type CanProtocol,
  canProtocols,
  engineRpm,
  reset,
  setting,
  type Speed,
  supportedPids,
  throttlePosition,
  vehicleSpeed,
} from "./obd";

/*
 * The ELM327 conversation over one command channel: setting the adapter up and finding the car's
 * protocol, and reading the three live PIDs. Plain async functions with no state of their own;
 * the adapter session runs them and owns what they return.
 */

type Channel = ReturnType<typeof createChannel>;

/** One poll of the three live PIDs, decoded. `receivedAt` is on the session's clock. */
export type Reading = {
  speed: Speed;
  rpm: number;
  throttlePercent: number;
  receivedAt: ClockTime;
};

/**
 * Why the adapter is not delivering data, by the failure classes the legacy app reports
 * (docs/ANALYTICS.md): the link dropped or never came up, a scan for the saved adapter did not
 * hear it, the adapter refused setup or went silent over a link that stayed up, or the adapter
 * answers but the car does not.
 */
export type LostProblem =
  | { reason: "adapter_unreachable" }
  | { reason: "adapter_not_found" }
  | { reason: "adapter_not_responding"; error: CommandError }
  | { reason: "vehicle_not_responding"; error: CommandError };

/** The protocol the car answered on, or why setup stopped. */
export type SetupResult = { ok: true; protocol: CanProtocol } | { ok: false; problem: LostProblem };

/**
 * Resets and configures the ELM327, then finds the car's CAN protocol: the stored one first,
 * then 6, 7, 8 and 9 in order with ATSP and 0100 (legacy wicanBleService.ts initializeElm327,
 * detectProtocolWithChannel). A refusal during setup is the adapter answering, usually a WayCAN
 * not in ELM327 mode. Silence is only the adapter's fault while the link is still up, so
 * `linkDropped` is asked before blaming it. Once the adapter is configured every failure is the
 * car, usually with the ignition off, unless the channel closed under it (the link dropped).
 */
export async function setUpAdapter(
  channel: Channel,
  storedProtocol: CanProtocol | null,
  linkDropped: () => Promise<boolean>,
): Promise<SetupResult> {
  for (const command of [reset, ...["ATE0", "ATL0", "ATS0", "ATH0"].map(setting)]) {
    const outcome = await channel.send<unknown>(command);
    if (outcome.ok) continue;
    const { error } = outcome;
    if (error.kind === "closed") return { ok: false, problem: { reason: "adapter_unreachable" } };
    if (error.kind !== "refused" && (await linkDropped()))
      return { ok: false, problem: { reason: "adapter_unreachable" } };
    return { ok: false, problem: { reason: "adapter_not_responding", error } };
  }

  const vehicle = (error: CommandError): SetupResult => ({
    ok: false,
    problem:
      error.kind === "closed"
        ? { reason: "adapter_unreachable" }
        : { reason: "vehicle_not_responding", error },
  });

  if (storedProtocol !== null) {
    const selected = await channel.send(setting(`ATSP${storedProtocol}`));
    if (!selected.ok) return vehicle(selected.error);
    const answer = await channel.send(supportedPids);
    if (answer.ok) return { ok: true, protocol: storedProtocol };
    if (answer.error.kind === "timeout" || answer.error.kind === "closed")
      return vehicle(answer.error);
  }

  let lastError: CommandError | null = null;
  for (const protocol of canProtocols) {
    const selected = await channel.send(setting(`ATSP${protocol}`));
    if (!selected.ok) {
      if (selected.error.kind === "timeout" || selected.error.kind === "closed")
        return vehicle(selected.error);
      lastError = selected.error;
      continue;
    }
    const answer = await channel.send(supportedPids);
    if (answer.ok) return { ok: true, protocol };
    if (answer.error.kind === "timeout" || answer.error.kind === "closed")
      return vehicle(answer.error);
    lastError = answer.error;
  }
  return lastError === null
    ? { ok: false, problem: { reason: "adapter_unreachable" } }
    : vehicle(lastError);
}

/** Reads speed, RPM and throttle once, in that order, or the first command's failure. */
export async function readLiveData(
  channel: Channel,
  clock: Clock,
): Promise<{ ok: true; reading: Reading } | { ok: false; error: CommandError }> {
  const speed = await channel.send(vehicleSpeed);
  if (!speed.ok) return speed;
  const rpm = await channel.send(engineRpm);
  if (!rpm.ok) return rpm;
  const throttle = await channel.send(throttlePosition);
  if (!throttle.ok) return throttle;
  return {
    ok: true,
    reading: {
      speed: speed.value,
      rpm: rpm.value,
      throttlePercent: throttle.value,
      receivedAt: clock.now(),
    },
  };
}
