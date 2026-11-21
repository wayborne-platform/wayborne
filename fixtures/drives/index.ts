import type { DriveOrigin, DriveTimeline } from "./drive";
import syntheticCommute from "./synthetic-commute.json";

/**
 * The manifest: every committed drive, by the name a dev link selects it with
 * (`drive=<name>`), with where it came from.
 */
export const drives = {
  "synthetic-commute": {
    origin: {
      kind: "synthetic",
      madeWith: "node scripts/make-synthetic-drive.ts",
      notes:
        "Four minutes from a speed plan and a gear model, not a real car. Plateau A (28 to 60 s): 72 km/h, 2000 rpm, 20.0% throttle. Plateau B (70 to 100 s): 100 km/h, 2500 rpm, 25.1%. Then a hard brake at 100 s, a hard acceleration at 140 s, over 80 mph from 150 to 185 s, and a stop. The route integrates those speeds over four straight legs from Maple Street to Harbor Road (made-up names at made-up places): 4387.8 m, 2.7 mi. Posted limits by route position: 45 mph over 0 to 59 (plateau A at the limit), 50 mph over 60 to 103 (plateau B 12 mph over it), none known from 104 on. Motion: unsafe-turning crossings at 10 s (pull-away) and a clustering pair at 205 and 205.8 s (the stop). Lifecycle scripts: left-while-moving (40.5 s and 125.5 s), left-while-stopped (225.5 s and 232.5 s), opened-while-moving (125.5 s), opened-at-the-brake (102.5 s).",
    },
    timeline: syntheticCommute,
  },
} as const satisfies Record<string, { origin: DriveOrigin; timeline: DriveTimeline }>;

/** A drive's name in the manifest. */
export type DriveName = keyof typeof drives;
