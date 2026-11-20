// What the phone itself reports while a drive records, beside location: its motion sensor and
// this app's own lifecycle. Each is a seam with a device implementation and a replaceable source.
export {
  type AppLifecycle,
  type AppTransition,
  appLaunchedInForeground,
  deviceLifecycle,
  replaceAppLifecycle,
  watchAppLifecycle,
} from "./lifecycle";
export { deviceMotion, type MotionSource, replaceMotionSource, watchMotion } from "./motion";
