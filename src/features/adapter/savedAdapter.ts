import { z } from "zod";
import { type AdapterId, isAdapterId } from "./central";
import { type CanProtocol, canProtocols } from "./obd";

/**
 * The adapter this phone connects to by itself: its id, the name it advertised when it last
 * connected (null when it advertised none), and the CAN protocol its car answered on, which the
 * next setup tries first (legacy SAVED_WICAN_ID_KEY, SAVED_WICAN_NAME_KEY, OBD_PROTOCOL_STORAGE_KEY).
 */
export type SavedAdapter = { id: AdapterId; name: string | null; protocol: CanProtocol | null };

/** The result shape of the device settings store. */
type Stored<T> = { ok: true; value: T } | { ok: false; message: string };

/**
 * Text settings the session keeps the saved adapter in. The root layout passes the drive
 * feature's device settings, which own the SQLite `setting` table.
 */
export type AdapterMemory = {
  read(key: string): Stored<string | null>;
  write(key: string, value: string): Stored<null>;
  remove(key: string): Stored<null>;
};

/** The setting row holding the saved adapter as JSON. */
const savedAdapterKey = "adapter";

const savedAdapterRow = z.object({
  id: z.custom<AdapterId>((value) => typeof value === "string" && isAdapterId(value)),
  name: z.string().nullable(),
  protocol: z
    .custom<CanProtocol>((value) => canProtocols.some((protocol) => protocol === value))
    .nullable(),
});

/** The saved adapter, or null when none is saved. A row that does not parse is warned about and treated as none. */
export function loadSavedAdapter(memory: AdapterMemory): SavedAdapter | null {
  const stored = memory.read(savedAdapterKey);
  if (!stored.ok) {
    console.warn("Could not read the saved adapter:", stored.message);
    return null;
  }
  if (stored.value === null) return null;
  let json: unknown;
  try {
    json = JSON.parse(stored.value);
  } catch {
    json = null;
  }
  const parsed = savedAdapterRow.safeParse(json);
  if (parsed.success) return parsed.data;
  console.warn("Ignored a saved adapter that does not parse:", stored.value);
  return null;
}

/** Stores the saved adapter. A failure is warned about: the session keeps it in memory meanwhile. */
export function storeSavedAdapter(memory: AdapterMemory, adapter: SavedAdapter) {
  const stored = memory.write(savedAdapterKey, JSON.stringify(adapter satisfies SavedAdapter));
  if (!stored.ok) console.warn("Could not store the saved adapter:", stored.message);
}

/** Deletes the saved adapter. */
export function clearSavedAdapter(memory: AdapterMemory) {
  const stored = memory.remove(savedAdapterKey);
  if (!stored.ok) console.warn("Could not forget the saved adapter:", stored.message);
}
