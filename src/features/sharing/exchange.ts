import { getDocumentAsync } from "expo-document-picker";
import { isAvailableAsync, shareAsync } from "expo-sharing";
import { create } from "zustand";

/** What the share sheet is told about a file: its title on Android, and its type. */
type ShareOptions = { dialogTitle: string; mimeType: string; UTI: string };

/**
 * The system sheets files leave and enter the app through. `share` opens the share sheet for a
 * file and resolves when the driver is back in the app; `pick` asks the driver for a file and
 * resolves its URI, or null when they cancelled.
 */
export type FileExchange = {
  share: (uri: string, options: ShareOptions) => Promise<void>;
  pick: () => Promise<string | null>;
};

/** The phone's own share sheet (expo-sharing) and document picker (expo-document-picker). */
const systemExchange: FileExchange = {
  share: async (uri, options) => {
    if (!(await isAvailableAsync())) throw new Error("Sharing is not available on this device.");
    await shareAsync(uri, options);
  },
  pick: async () => {
    const result = await getDocumentAsync({ type: "*/*", copyToCacheDirectory: true });
    return result.canceled ? null : (result.assets[0]?.uri ?? null);
  },
};

const useExchangeStore = create<{ exchange: FileExchange }>(() => ({ exchange: systemExchange }));

/** The sheets in use now. */
export function currentExchange() {
  return useExchangeStore.getState().exchange;
}

/**
 * Replaces the share sheet, the document picker, or both, until the next replacement; a missing
 * one goes back to the system's. The development feature calls it so scenarios can import a file
 * without driving the picker.
 */
export function replaceFileExchange(replacement: Partial<FileExchange>) {
  useExchangeStore.setState({ exchange: { ...systemExchange, ...replacement } });
}

/** Resolves once the frame after next has drawn, so a busy label set just before shows while work blocks the JS thread. */
export function untilPainted() {
  return new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
}
