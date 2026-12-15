// Spike entry: registers the headless wake task before Expo Router loads, so a process started by
// the companion service (no activity, no React tree) still finds it.
import "./src/spike/wakeTask";
import "expo-router/entry";
