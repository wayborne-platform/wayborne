import { requireOptionalNativeModule } from "expo";

/** One companion association: the system's id for it, the adapter's address, and its name. */
export type Association = { id: number; address: string | null; name: string | null };

type WaycanPresence = {
  supported(): boolean;
  associations(): Association[];
  associate(): Promise<Association>;
  observe(associationId: number): void;
  stopObserving(associationId: number): void;
  disassociate(associationId: number): void;
  startDriveService(address: string | null): void;
};

/** The spike's native module. Null off Android, where it is not built. */
export const waycanPresence = requireOptionalNativeModule<WaycanPresence>("WaycanPresence");
