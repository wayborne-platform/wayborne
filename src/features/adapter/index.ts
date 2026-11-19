// The OBD adapter: the Bluetooth central seam, the one adapter session that finds, connects,
// remembers and reconnects the WiCAN, and the ELM327 conversation over its link.
export type { AdapterId, BluetoothAccess, Central, ScanEnd } from "./central";
export { isAdapterId } from "./central";
export type { CommandError } from "./elm327";
export type { LostProblem, Reading } from "./elmSession";
export { type CanProtocol, speedInMph } from "./obd";
export {
  type AdapterState,
  type BluetoothProblem,
  connectAdapter,
  type Discovery,
  forgetAdapter,
  type ListedAdapter,
  replaceCentral,
  retryAdapter,
  searchForAdapters,
  speedHistoryLength,
  startAdapter,
  useAdapter,
  useAdapterState,
  watchAdapter,
} from "./session";
export type { DongleTransport, TransportEvents } from "./transport";
