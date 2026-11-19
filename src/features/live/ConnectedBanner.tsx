import { useAdapterState } from "@/features/adapter";
import { Banner } from "@/ui/Banner";

/**
 * The legacy "Connected!" banner (screens/LiveScreen.tsx), shown over every screen when live data
 * starts to flow: once per adapter session, so again after the session is set up anew. The root
 * layout mounts it once.
 */
export function ConnectedBanner() {
  const since = useAdapterState((state) => (state.status === "ready" ? state.since : null));
  return since === null ? null : (
    <Banner key={since} testID="connected-banner" message="Connected!" />
  );
}
