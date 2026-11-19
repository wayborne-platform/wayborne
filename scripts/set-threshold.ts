import type { Driver } from "./scenario.ts";

/**
 * A scenario step body that opens Settings from Home, steps the Speeding Threshold from the
 * default 5 mph up to `mph` with the plus button, checking the field after each tap, and closes
 * the menu with "Done", which saves it. Ends on Home.
 */
export async function raiseThreshold(app: Driver, mph: number) {
  await app.press("home-tab");
  await app.press("home-settings");
  await app.waitFor("settings-menu");
  await app.expectText("settings-threshold", "5");
  for (let value = 6; value <= mph; value += 1) {
    await app.press("settings-threshold-increase");
    await app.waitForText("settings-threshold", String(value), 5_000);
  }
  await app.press("settings-done");
  await app.waitFor("home-screen");
  await app.expectAbsent("settings-screen");
}
