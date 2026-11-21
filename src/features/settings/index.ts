// Device settings: one store, loaded once at app start, the Settings menu that changes it, and
// turning background recording on and off, which Live and car setup offer too. Car setup also
// sets the speeding threshold.
export { turnOffBackgroundRecording, turnOnBackgroundRecording } from "./backgroundRecording";
export { SettingsMenu } from "./SettingsMenu";
export { loadSettings, setSpeedingThreshold, useSettings } from "./store";
