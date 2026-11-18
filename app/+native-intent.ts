/**
 * Expo Router calls this for every link the OS opens the app with, cold or warm, and routes to
 * what it returns. In development a dev scenario link starts a replayed drive and opens Live.
 * In a release build Metro folds `__DEV__` to false and drops the block, so the development
 * feature is not in the bundle and every link routes as it is.
 */
export async function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  if (__DEV__) {
    const { openDevLink } = await import("@/features/development");
    return openDevLink(path) ?? path;
  }
  return path;
}
