// What the phone itself reports while a drive records, beside location: its motion sensor and
// this app's own lifecycle. Each is a seam with a device implementation and a replaceable source.
// Motion also answers whether it may be read, for car setup's permissions step.
export {
  type AppLifecycle,
  type AppTransition,
  appLaunchedInForeground,
  appVisible,
  deviceLifecycle,
  replaceAppLifecycle,
  watchAppLifecycle,
  watchAppVisibility,
} from "./lifecycle";
export {
  deviceMotion,
  type MotionSource,
  readMotionPermission,
  replaceMotionSource,
  requestMotionPermission,
  watchMotion,
} from "./motion";
