import { readFile } from "node:fs/promises";
import { replayDrive } from "../scripts/replay-drive.ts";
import type { Scenario } from "../scripts/scenario.ts";

/**
 * "Share" on the Wednesday 10:00 commute's trip screen draws the legacy trip card off screen,
 * captures it, and opens the real share sheet, which reads "Sharing image". The capture is the
 * PNG the app moves into its cache as `wayborne-trip-<start time>.png`, the trip export's naming;
 * on Android the legacy scale is 1, so it is 1080 by 1350 pixels (the 360 by 450 card at 3x). The
 * run folder keeps it as `share-card.png` to look at.
 */
export default {
  description:
    "'Share' on the 10:00 commute's trip screen opens the system share sheet with 'Sharing image', and the shared PNG is named wayborne-trip-<start time>.png and is 1080 by 1350 pixels.",
  startsAt: "home-screen",
  steps: [
    {
      name: "The 10:00 commute finishes",
      run: (app) => replayDrive(app, "2026-11-11T10:00", 1, "route"),
    },
    {
      name: "Share on the trip screen opens the share sheet with an image",
      run: async (app) => {
        await app.press("trips-row-0");
        await app.waitFor("trip-share");
        await app.expectText("trip-share-label", "Share");
        await app.press("trip-share");
        await app.waitForLabel("Sharing image", 30_000);
      },
    },
    {
      name: "Back closes the sheet and the button reads Share again",
      run: async (app) => {
        await app.back();
        await app.waitForText("trip-share-label", "Share", 10_000);
      },
    },
    {
      name: "The shared image is a named 1080 by 1350 PNG",
      run: async (app) => {
        // The app moves view-shot's capture out of whichever cache view-shot picked into its own
        // cache, so both caches are listed: the named file must be the only capture left.
        const captures = (
          await Promise.all(
            (["cache", "external-cache"] as const).map(async (folder) =>
              (await app.listAppFiles(folder)).map((file) => `${folder}/${file}`),
            ),
          )
        )
          .flat()
          .filter((file) => {
            const name = file.split("/").at(-1) ?? "";
            return (
              name.startsWith("ReactNative-snapshot-image") ||
              /^wayborne-trip-[\dT-]+Z\.png$/.test(name)
            );
          });
        const [capture, ...others] = captures;
        if (
          capture === undefined ||
          others.length > 0 ||
          !capture.startsWith("cache/wayborne-trip-")
        )
          throw new Error(
            `Expected one image named cache/wayborne-trip-<start time>.png, found ${JSON.stringify(captures)}.`,
          );
        const png = await readFile(await app.pullAppFile(capture, "share-card.png"));
        // A PNG's IHDR chunk holds the width and height, big-endian, at bytes 16 and 20.
        const signature = png.subarray(1, 4).toString("ascii");
        const size = `${png.readUInt32BE(16)} by ${png.readUInt32BE(20)}`;
        if (signature !== "PNG" || size !== "1080 by 1350")
          throw new Error(`The capture is ${signature} ${size}, not a 1080 by 1350 PNG.`);
      },
    },
  ],
} satisfies Scenario;
