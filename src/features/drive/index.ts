// Defines the background location task on import, which expo-task-manager requires at module scope.
import "./backgroundTask";

export {
  type BackgroundService,
  changeBackgroundRecording,
  useBackgroundRecording,
} from "./background";
export {
  changeScoringThreshold,
  readDeviceSetting,
  removeDeviceSetting,
  scoringThreshold,
  writeDeviceSetting,
} from "./deviceSettings";
export { isTripId, nextCheckAt, type TripId, type TripState } from "./lifecycle";
export {
  recentTripLimit,
  retryTripList,
  startTripRecorder,
  type TripSnapshot,
  tripDurationMinutes,
  useTripList,
  watchTripState,
} from "./recorder";
export type { ArchiveRefusal } from "./archive";
export type { ArchiveScope, TripPlaces, TripSummary } from "./storage";
export {
  type ArchiveSource,
  exportTripArchive,
  type ImportOutcome,
  importTripArchive,
} from "./tripData";
export { loadTripDetail, type TripDetail } from "./tripDetail";
