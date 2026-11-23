import { File, Paths } from "expo-file-system";
import { type ComponentRef, useRef } from "react";
import { PixelRatio, Platform, View } from "react-native";
import { captureRef } from "react-native-view-shot";
import { ScopedTheme } from "uniwind";
import { create } from "zustand";
import { currentExchange, untilPainted } from "./exchange";
import { type TripCard, TripShareCard } from "./TripShareCard";

/** The share image in pixels: the 360 by 450 card at 3x, 4:5 (legacy useShareCard.tsx). */
const imageWidth = 1080;
const imageHeight = 1350;
/**
 * view-shot reads the size as pixels on Android but as points on iOS, which it then renders at
 * the screen scale, so iOS divides by the pixel ratio (legacy OUTPUT_SCALE).
 */
const outputScale = Platform.OS === "ios" ? PixelRatio.get() : 1;
/** The longest a card may take to lay out and load its wordmark. */
const readyTimeoutMs = 5_000;

/**
 * The shared image's file name, in the style of the trip export's (archiveFiles.ts): the app,
 * "trip", and the trip's start time, such as `wayborne-trip-2026-11-11T16-00-00-000Z.png`.
 */
function cardFileName(startedAt: number) {
  return `wayborne-trip-${new Date(startedAt).toISOString().replaceAll(/[:.]/g, "-")}.png`;
}

/** A mounted View, which view-shot captures. */
type HostView = ComponentRef<typeof View>;

/**
 * The card being shared. The host calls `laidOut` with its view once laid out, and
 * `imageSettled` once the wordmark has loaded or failed.
 */
type Pending = { card: TripCard; laidOut: (view: HostView) => void; imageSettled: () => void };

const useShareCardStore = create<{ pending: Pending | null }>(() => ({ pending: null }));

/**
 * Shares a trip as the legacy share card image: mounts the card in `ShareCardHost`, waits for it
 * to lay out and load its wordmark, captures it as a 1080 by 1350 PNG, moves it into the app's
 * cache under `cardFileName` (view-shot names it at random), and opens the share sheet with the
 * title "Share trip". Rejects when the card was not ready within 5 s, the capture failed,
 * or sharing is unavailable; dismissing the sheet resolves. The card unmounts either way.
 */
export async function shareTripCard(card: TripCard) {
  let laidOut: (view: HostView) => void = () => {};
  let imageSettled = () => {};
  const ready = Promise.all([
    new Promise<HostView>((resolve) => (laidOut = resolve)),
    new Promise<void>((resolve) => (imageSettled = resolve)),
  ]);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error("The share image could not be prepared.")),
      readyTimeoutMs,
    );
  });
  useShareCardStore.setState({
    pending: { card, laidOut: (view) => laidOut(view), imageSettled: () => imageSettled() },
  });
  let capture: File | null = null;
  try {
    const [view] = await Promise.race([ready, timedOut]);
    clearTimeout(timer);
    // Layout is done, but the SVG draws on the following frame.
    await untilPainted();
    capture = new File(
      await captureRef(view, {
        format: "png",
        width: imageWidth / outputScale,
        height: imageHeight / outputScale,
      }),
    );
    // Moving updates `capture` to the new path, so the cleanup below finds the file either way.
    await capture.move(new File(Paths.cache, cardFileName(card.startedAt)), { overwrite: true });
    await currentExchange().share(capture.uri, {
      dialogTitle: "Share trip",
      mimeType: "image/png",
      UTI: "public.png",
    });
  } finally {
    clearTimeout(timer);
    useShareCardStore.setState({ pending: null });
    // Android resolves the share before the receiving app may have read the file, so the capture
    // stays in the cache there, as the legacy app left it.
    if (capture?.exists === true && Platform.OS === "ios") capture.delete();
  }
}

/**
 * Where a card being shared is drawn: off screen, four card widths to the left, always in the
 * dark theme, hidden from screen readers. Renders nothing otherwise. Place it once in a screen
 * that calls `shareTripCard`.
 */
export function ShareCardHost() {
  const pending = useShareCardStore((store) => store.pending);
  const view = useRef<HostView>(null);
  if (pending === null) return null;
  return (
    <View
      ref={view}
      collapsable={false}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={() => {
        if (view.current) pending.laidOut(view.current);
      }}
      className="absolute top-0 -left-360 h-share-card-height w-share-card-width"
    >
      <ScopedTheme theme="dark">
        <TripShareCard card={pending.card} onImageSettled={pending.imageSettled} />
      </ScopedTheme>
    </View>
  );
}
