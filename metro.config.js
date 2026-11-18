// @ts-check
/** Metro config: Expo's defaults plus Uniwind, which compiles src/ui/tokens.css and the class names at build time. */
const { getDefaultConfig } = require("expo/metro-config");
const { withUniwindConfig } = require("uniwind/metro");

module.exports = withUniwindConfig(getDefaultConfig(__dirname), {
  cssEntryFile: "./src/ui/tokens.css",
  dtsFile: "./uniwind-types.d.ts",
});
