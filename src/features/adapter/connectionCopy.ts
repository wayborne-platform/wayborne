import { Platform } from "react-native";
import type { CommandError } from "./elm327";
import type { LostProblem } from "./elmSession";
import type { BluetoothProblem } from "./session";

/** The legacy app's wording for a failed command, shown after "Last error: " and in connect errors. */
export function describeError(error: CommandError) {
  switch (error.kind) {
    case "timeout":
      return `WayCAN timed out after ${error.command}`;
    case "refused":
      return `WayCAN rejected ${error.command}`;
    case "adapter-error":
      return `WayCAN returned ${error.message}`;
    case "malformed":
      return `WayCAN returned a short PID ${error.command.slice(2)} response`;
    case "closed":
      return "WayCAN telemetry channel failed";
  }
}

/** The legacy lines for a radio that is off, missing, or still starting (bluetoothUnavailablePatch). */
const radioMessages = {
  off: "Bluetooth is turned off.",
  unsupported: "Bluetooth Low Energy is not supported on this device.",
  "not-ready": "Bluetooth is not ready.",
} as const;

/**
 * What stopped a connect, in the legacy app's words (services/wicanBleService.ts): its Bluetooth
 * errors, its connect timeout, its scan-for-saved and protocol messages, and the failed command.
 * The Android permission line names Nearby devices, the setting Android shows; iOS names Bluetooth.
 */
export function problemMessage(problem: LostProblem | BluetoothProblem) {
  switch (problem.reason) {
    case "bluetooth_permission":
      return Platform.OS === "android"
        ? "Allow Nearby devices so Wayborne can find the WayCAN."
        : "Allow Bluetooth so Wayborne can connect to the WayCAN.";
    case "bluetooth_unavailable":
      return radioMessages[problem.bluetooth];
    case "adapter_unreachable":
      return "WayCAN connection timed out.";
    case "adapter_not_found":
      return "The saved adapter is not in range.";
    case "adapter_not_responding":
      return describeError(problem.error);
    case "vehicle_not_responding":
      return "No supported OBD-II protocol returned PID data.";
  }
}
