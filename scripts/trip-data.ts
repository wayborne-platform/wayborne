import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import type { Driver } from "./scenario.ts";

/*
 * Steps the trip data scenarios share: exporting and importing through Settings, reading the
 * archive files the app writes, and reading the database rows an archive must rebuild.
 */

/** The fields of a trip archive the scenarios check, as the app writes them. */
type Archive = {
  format: string;
  schemaVersion: number;
  kind: string;
  exportedAt: string;
  appVersion: string | null;
  trips: {
    id: string;
    startedAt: number;
    lastSampleAt: number;
    endedAt: number | null;
    places: { start: string | null; end: string | null } | null;
    samples: { at: number; position: { fixAt: number | null } | null }[];
    events: { kind: string; at: number }[];
  }[];
};

/** Opens Settings from Home and scrolls to the Trip data buttons. */
export async function openTripData(app: Driver) {
  await app.press("home-tab");
  await app.press("home-settings");
  await app.waitFor("settings-menu");
  await app.scrollTo("settings-export-trips");
}

/**
 * Exports every trip from Settings through the real share sheet ("Sharing 1 file"), closes the
 * sheet with back, and returns the archive the app wrote to its cache, copied into the run folder
 * as `name`. Expects Settings open at the Trip data buttons.
 */
export async function exportAllTrips(app: Driver, name: string) {
  const before = await app.listAppFiles("cache");
  await app.press("settings-export-trips");
  await app.waitForLabel("Sharing 1 file", 30_000);
  await app.back();
  await app.waitForText("settings-export-trips", "Export all trips", 10_000);
  return readNewArchive(app, before, "history", name);
}

/**
 * The one archive of `kind` in the app's cache that was not in `before`, copied into the run
 * folder as `name`, with its text and parsed value.
 */
export async function readNewArchive(
  app: Driver,
  before: readonly string[],
  kind: "trip" | "history",
  name: string,
) {
  const added = (await app.listAppFiles("cache")).filter(
    (file) =>
      !before.includes(file) && file.startsWith(`wayborne-${kind}-`) && file.endsWith(".json"),
  );
  const [file, ...others] = added;
  if (file === undefined || others.length > 0)
    throw new Error(
      `Expected one new ${kind} archive in the cache, found ${JSON.stringify(added)}.`,
    );
  const text = await readFile(await app.pullAppFile(`cache/${file}`, name), "utf8");
  const archive: Archive = JSON.parse(text);
  return { file, text, archive };
}

/**
 * Points the document picker at `name` in the app's documents folder with the dev exchange link,
 * which answers with an alert titled "Exchange" over Settings, closes that alert, and waits for
 * the Settings card.
 */
export async function pickWithSeam(app: Driver, name: string) {
  await app.openLink(`wayborne-redo-dev://dev/exchange?pick=${name}`);
  await app.expectDialog(`Pick ${name}, share system.`);
  await app.answerDialog("OK");
  await app.waitFor("settings-menu");
}

/**
 * Taps "Import trips" with the picker already pointed at a file, and checks the result alert's
 * text, then closes it. Expects Settings open at the Trip data buttons.
 */
export async function importExpecting(app: Driver, message: string) {
  await app.press("settings-import-trips");
  await app.expectDialog(message, 120_000);
  await app.answerDialog("OK");
  await app.waitForText("settings-import-trips", "Import trips", 10_000);
}

/** The text of each element, by testID, for comparing what the screens show before and after. */
export async function readTexts(app: Driver, ids: readonly string[]) {
  const texts: Record<string, string> = {};
  for (const id of ids) texts[id] = await app.readText(id);
  return texts;
}

/** Fails unless two readings of the same elements are equal, naming each one that differs. */
export function expectSameTexts(before: Record<string, string>, after: Record<string, string>) {
  const differences = Object.keys(before).filter((id) => before[id] !== after[id]);
  if (differences.length > 0)
    throw new Error(
      `These differ after the import: ${differences.map((id) => `${id}: ${JSON.stringify(before[id])} became ${JSON.stringify(after[id])}`).join("; ")}.`,
    );
}

/** The tables an archive rebuilds, each with its rows in a stable order. */
const tables = {
  trip: "SELECT * FROM trip ORDER BY id",
  sample: "SELECT * FROM sample ORDER BY trip_id, seq",
  trip_event: "SELECT * FROM trip_event ORDER BY trip_id, seq",
  trip_score: "SELECT * FROM trip_score ORDER BY trip_id",
} as const;

/** Every row of the tables an archive rebuilds, from a database the driver pulled. */
export function readTripRows(database: string) {
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    return Object.fromEntries(
      Object.entries(tables).map(([table, sql]) => [
        table,
        db
          .prepare(sql)
          .all()
          .map((row) => ({ ...row })),
      ]),
    );
  } finally {
    db.close();
  }
}

/**
 * Compares two readings of the trip tables row by row, column by column, skipping `ignored`
 * columns as `table.column`. Returns how many rows each table has; fails naming the first
 * differences.
 */
export function expectSameRows(
  before: ReturnType<typeof readTripRows>,
  after: ReturnType<typeof readTripRows>,
  ignored: readonly string[] = [],
) {
  const differences: string[] = [];
  const counts: Record<string, number> = {};
  for (const table of Object.keys(tables)) {
    const left = before[table] ?? [];
    const right = after[table] ?? [];
    counts[table] = left.length;
    if (left.length !== right.length)
      differences.push(`${table} has ${left.length} rows before and ${right.length} after`);
    left.forEach((row, index) => {
      const other = right[index] ?? {};
      for (const [column, value] of Object.entries(row))
        if (!ignored.includes(`${table}.${column}`) && value !== other[column])
          differences.push(
            `${table} row ${index} ${column}: ${JSON.stringify(value)} became ${JSON.stringify(other[column])}`,
          );
    });
  }
  if (differences.length > 0) throw new Error(differences.slice(0, 8).join("; "));
  return counts;
}
