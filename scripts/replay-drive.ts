import type { Driver } from "./scenario.ts";

/**
 * A scenario step body that replays the whole synthetic commute at 40x with the replay clock
 * pinned to `clockAt` (local `YYYY-MM-DDTHH:mm`), with the fixture's posted limits or none
 * (`limits`), then waits on Trips until it has ended.
 * `trips` is how many trips exist once it has started, and it must start later than every
 * earlier one, so it is the newest row: Trips counts it as soon as it opens, then its row turns
 * from "Current Trip" to "Unknown route" when the grace period runs out, and to its place-name
 * title once the recorder has named its start and end. `phone` adds the motion and lifecycle
 * options of the dev link, such as `&motion=drive&phone=left-while-moving`; without them the
 * replay has no motion reading and no lifecycle change.
 */
export async function replayDrive(
  app: Driver,
  clockAt: string,
  trips: number,
  limits: "route" | "none",
  phone = "",
) {
  await app.openLink(
    `wayborne-redo-dev://dev/scenario?drive=synthetic-commute&speed=40&clockAt=${clockAt}&limits=${limits}${phone}`,
  );
  await app.waitForText("live-connection", /^Connected\./, 15_000);
  await app.press("trips-tab");
  await app.waitForText(
    "trips-subtitle",
    `${trips} completed trip${trips === 1 ? "" : "s"}`,
    15_000,
  );
  await app.waitForText("trips-row-0-title", "Maple Street → Harbor Road", 60_000);
}
