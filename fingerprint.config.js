// @ts-check
/**
 * Native fingerprint settings. @expo/fingerprint reads this file for every caller,
 * so scripts/mobile-install.ts and `eas fingerprint:generate` compute the same hash.
 */
const { DEFAULT_SOURCE_SKIPS, SourceSkips } = require("expo/fingerprint");

/** @type {import("expo/fingerprint").Config} */
module.exports = {
  // `expo prebuild` generates these folders from the hashed inputs.
  ignorePaths: ["android/**", "ios/**"],
  // Scripts here only start Node tools. Trade-off: a lifecycle script such as `postinstall` that
  // patches native code would no longer move the hash. Revisit this if one is added.
  sourceSkips: DEFAULT_SOURCE_SKIPS | SourceSkips.PackageJsonScriptsAll,
};
