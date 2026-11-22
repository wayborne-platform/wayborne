// Device settings: one store, loaded once at app start, the Settings menu that changes it, and
// turning background recording on and off, which Live and car setup offer too, with what to say
// about it. Car setup also sets the speeding threshold.
export {
  backgroundStatus,
  turnOffBackgroundRecording,
  turnOnBackgroundRecording,
} from "./backgroundRecording";
export { SettingsMenu } from "./SettingsMenu";
export { loadSettings, setSpeedingThreshold, useSettings } from "./store";
