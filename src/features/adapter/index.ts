// The OBD adapter: the Bluetooth central seam, the one adapter session that finds, connects,
// remembers and reconnects the WayCAN, and the ELM327 conversation over its link: live data, the
// check-engine lamp and trouble codes, and the sensor support scan, with the legacy wording for
// what stopped a connect.
export type { AdapterId, BluetoothAccess, Central, ScanEnd } from "./central";
export { isAdapterId } from "./central";
export { describeError, problemMessage } from "./connectionCopy";
export type { CommandError } from "./elm327";
export type { LostProblem, Reading } from "./elmSession";
export { type CanProtocol, speedInMph } from "./obd";
export type {
  CheckEngineFailure,
  CheckEngineReport,
  FoundCode,
  SensorScan,
  TroubleCode,
  TroubleCodeKind,
} from "./obdDiagnostics";
export {
  type AdapterState,
  type BluetoothProblem,
  connectAdapter,
  type Discovery,
  forgetAdapter,
  foundAdapters,
  type ListedAdapter,
  readAdapterOnce,
  readCheckEngine,
  replaceCentral,
  retryAdapter,
  scanSensorSupport,
  searchForAdapters,
  speedHistoryLength,
  startAdapter,
  useAdapter,
  useAdapterState,
  watchAdapter,
} from "./session";
export type { DongleTransport, TransportEvents } from "./transport";
