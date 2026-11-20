// Defines the background location task on import, which expo-task-manager requires at module scope.
import "./backgroundTask";

export { changeBackgroundRecording, useBackgroundRecording } from "./background";
export {
  changeScoringThreshold,
  readDeviceSetting,
  removeDeviceSetting,
  scoringThreshold,
  writeDeviceSetting,
} from "./deviceSettings";
export {
  recentTripLimit,
  retryTripList,
  startTripRecorder,
  tripDurationMinutes,
  useTripList,
} from "./recorder";
export type { TripPlaces, TripSummary } from "./storage";
export { loadTripDetail, type TripDetail } from "./tripDetail";
