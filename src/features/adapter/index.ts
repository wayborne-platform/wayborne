export type { CommandError } from "./elm327";
export { speedInMph } from "./obd";
export {
  type AdapterState,
  type Reading,
  speedHistoryLength,
  startAdapterSession,
  useAdapterState,
  watchAdapter,
} from "./session";
export type { DongleTransport, TransportEvents } from "./transport";
