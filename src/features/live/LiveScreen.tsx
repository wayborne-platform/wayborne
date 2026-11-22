import { type ReactNode, useState } from "react";
import { Alert, Text, View } from "react-native";
import {
  type AdapterState,
  describeError,
  type Reading,
  retryAdapter,
  searchForAdapters,
  speedInMph,
  useAdapter,
} from "@/features/adapter";
import { CheckEngineCard } from "@/features/diagnostics";
import { useBackgroundRecording } from "@/features/drive";
import { type PostedLimit, useSpeedLimit } from "@/features/location";
import {
  backgroundStatus,
  turnOffBackgroundRecording,
  turnOnBackgroundRecording,
} from "@/features/settings";
import { HeaderIconButton } from "@/ui/HeaderIconButton";
import { Icon } from "@/ui/Icon";
import { PillButton } from "@/ui/PillButton";
import { ReadoutGrid } from "@/ui/ReadoutGrid";
import { Screen, ScreenTitle } from "@/ui/Screen";
import { SectionHeading } from "@/ui/SectionHeading";
import { StatusPanel } from "@/ui/StatusPanel";
import { LocationCard } from "./LocationCard";
import { PairingSheet } from "./PairingSheet";
import { SpeedChart } from "./SpeedChart";

const setupSteps = [
  "Plug the WayCAN into the OBD-II port.",
  "Turn the ignition on.",
  "Tap Connect adapter and choose it from the list.",
] as const;

/**
 * "5 mph over the limit", "12 mph under the limit", "At the limit", or the chart's plain subtitle
 * while no limit is known. Live shows speeding only here and on the chart, never in a dialog
 * (screens/LiveScreen.tsx formatSpeedVsLimit).
 */
function speedVersusLimit(speedMph: number, limit: PostedLimit) {
  if (limit.kind === "unknown") return "Vehicle speed over the last 30 seconds";
  const delta = Math.round(speedMph - limit.mph);
  if (delta === 0) return "At the limit";
  return `${Math.abs(delta)} mph ${delta > 0 ? "over" : "under"} the limit`;
}

/**
 * The Live tab. It shows the adapter session and the posted limit from their stores and calls
 * only the session's actions: the location permission card while location is off, the check
 * engine alert while the last check found the lamp on, the connection panel in every state with "Retry now" and "Connect adapter" (or "Adapter setup")
 * while no data flows, the setup steps while nothing is connected, the pairing sheet, and the
 * readouts and speed chart, against the limit while one is known, while readings arrive. The
 * header has the background logging button, and under the title while background recording is on
 * a badge with what the location service is doing (see `backgroundStatus`). Rendered by the
 * `app/live.tsx` route.
 */
export function LiveScreen() {
  const state = useAdapter((adapter) => adapter.state);
  const hasSaved = useAdapter((adapter) => adapter.saved !== null);
  const limit = useSpeedLimit();
  const [pairing, setPairing] = useState(false);
  const openPairing = () => {
    setPairing(true);
    void searchForAdapters();
  };
  const disconnected = state.status === "disconnected" || state.status === "unavailable";
  return (
    <Screen testID="live-screen">
      <LiveHeader />
      <LocationCard />
      <CheckEngineCard />
      <ConnectionPanel
        state={state}
        actions={
          state.status === "ready" ? null : (
            <>
              {hasSaved ? (
                <PillButton
                  testID="live-retry"
                  label="Retry now"
                  icon="refresh"
                  variant="default"
                  onPress={() => void retryAdapter()}
                />
              ) : null}
              <PillButton
                testID="live-connect"
                label={hasSaved ? "Adapter setup" : "Connect adapter"}
                icon="bluetooth-connect"
                variant={hasSaved ? "default" : "accent"}
                onPress={openPairing}
              />
            </>
          )
        }
      />
      {disconnected ? <SetupSteps /> : null}
      <PairingSheet visible={pairing} onClose={() => setPairing(false)} />
      {state.status === "ready" ? (
        <>
          <Readouts reading={state.reading} limit={limit} />
          <View testID="live-speed" className="mt-section">
            <SectionHeading
              testID="live-speed-heading"
              title="Speed"
              subtitle={speedVersusLimit(speedInMph(state.reading.speed), limit)}
              className="mb-3"
            />
            <View className="w-full items-center rounded-panel-lg bg-card px-2 py-panel shadow-raised">
              <SpeedChart
                testID="live-speed-chart"
                speeds={state.speedHistory.map(speedInMph)}
                limit={limit.kind === "known" ? limit.mph : null}
              />
            </View>
          </View>
        </>
      ) : null}
    </Screen>
  );
}

/**
 * Turns background recording on after the legacy Live confirmation, then reports the outcome in
 * an alert with the legacy Live copy (screens/LiveScreen.tsx handleBackgroundToggle).
 */
function confirmBackgroundOn() {
  Alert.alert(
    "Enable Background Monitoring",
    "Wayborne can keep trip logging active when you switch apps if background permissions are allowed. Keep the paired WayCAN in range. This may affect battery life.",
    [
      { text: "Cancel", style: "cancel" },
      {
        text: "Enable",
        onPress: () =>
          void turnOnBackgroundRecording().then((result) =>
            result.ok
              ? Alert.alert(
                  "Background Monitoring Enabled",
                  "Wayborne will collect BLE vehicle data when available and log nothing when the WayCAN cannot respond.",
                )
              : Alert.alert("Background Monitoring Failed", result.message),
          ),
      },
    ],
  );
}

/** Turns background recording off at once, and says so with the legacy Live copy. */
function turnBackgroundOff() {
  const result = turnOffBackgroundRecording();
  if (result.ok)
    Alert.alert(
      "Background Monitoring Disabled",
      "Wayborne will only collect trip data while the app is open.",
    );
  else Alert.alert("Background Monitoring Failed", result.message);
}

/**
 * Live's title with the legacy badge under it while background recording is on, and the
 * background logging button: `cloud-check` in success colour to turn it off, `cloud-off-outline`
 * in secondary text to turn it on. The badge keeps the legacy look while the location service
 * works, and says it is not logging, in warning text, when it could not start.
 */
function LiveHeader() {
  const background = useBackgroundRecording((recording) => recording.enabled);
  const status = backgroundStatus(useBackgroundRecording((recording) => recording.service));
  return (
    <View className="-mr-0.75 mb-4 flex-row items-start justify-between gap-2 pt-2">
      <View className="min-w-0 flex-1">
        <ScreenTitle testID="live-title">Live</ScreenTitle>
        {background ? (
          <View
            testID="live-background-badge"
            accessible
            accessibilityLabel={status.badge}
            className="mt-0.5 flex-row items-center gap-1"
          >
            <Icon
              name={status.working ? "cloud-check" : "cloud-alert"}
              className={`text-icon-3xs ${status.working ? "text-success-text" : "text-warning-text"}`}
            />
            <Text
              className={`flex-shrink text-caption font-semibold ${status.working ? "text-success-text" : "text-warning-text"}`}
            >
              {status.badge}
            </Text>
          </View>
        ) : null}
      </View>
      <View className="flex-row items-center">
        <HeaderIconButton
          testID="live-background"
          icon={background ? "cloud-check" : "cloud-off-outline"}
          tone={background ? "success" : "muted"}
          accessibilityLabel={
            background ? "Turn off background logging" : "Turn on background logging"
          }
          onPress={background ? turnBackgroundOff : confirmBackgroundOn}
        />
      </View>
    </View>
  );
}

/** "Last update: 4:05:09 PM", the legacy panel's time of the newest reading. */
function lastUpdate(reading: Reading) {
  const time = new Date(reading.receivedAt).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
  return `Last update: ${time}`;
}

/**
 * The connection panel for each adapter state, with the legacy app's icons and copy
 * (screens/LiveScreen.tsx connectionStatus). Bluetooth off or not allowed reads as Disconnected,
 * as it does there. `actions` sit inside the panel.
 */
function ConnectionPanel({ state, actions }: { state: AdapterState; actions: ReactNode }) {
  const testID = "live-connection";
  switch (state.status) {
    case "disconnected":
    case "unavailable":
      return (
        <StatusPanel
          testID={testID}
          actions={actions}
          icon="bluetooth-off"
          tone="neutral"
          title="Disconnected"
          message="Pair a WayCAN adapter to start live data and trip logging."
        />
      );
    case "connecting":
    case "initialising":
      return (
        <StatusPanel
          testID={testID}
          actions={actions}
          icon="bluetooth-connect"
          tone="primary"
          title="Connecting to OBD data"
          message={`Pairing with ${state.adapter} and checking the vehicle protocol.`}
        />
      );
    case "ready":
      return (
        <StatusPanel
          testID={testID}
          icon="car-connected"
          tone="success"
          title="Connected"
          message={`Receiving live OBD data from ${state.adapter}. ${lastUpdate(state.reading)}.`}
        />
      );
    case "waiting":
      return state.problem === null ||
        state.problem.reason === "adapter_unreachable" ||
        state.problem.reason === "adapter_not_found" ? (
        <StatusPanel
          testID={testID}
          actions={actions}
          icon="bluetooth"
          tone="neutral"
          title={`Waiting for ${state.adapter}`}
          message={
            state.scanning
              ? `Scanning for ${state.adapter}. Wayborne connects automatically when it is powered on.`
              : "Wayborne connects automatically when the adapter is powered on. Start the vehicle to begin."
          }
        />
      ) : (
        <StatusPanel
          testID={testID}
          actions={actions}
          icon="alert-circle-outline"
          tone="error"
          title="Adapter connected, no OBD data"
          message={`Wayborne can see ${state.adapter}, but the vehicle is not returning live data. Keep the ignition on, then retry.`}
          error={`Last error: ${describeError(state.problem.error)}`}
        />
      );
  }
}

/** Speed, RPM, throttle and the posted limit, which shows the legacy "--" while none is known. */
function Readouts({ reading, limit }: { reading: Reading; limit: PostedLimit }) {
  return (
    <ReadoutGrid
      testID="live-readout"
      className="mt-4"
      readouts={[
        {
          id: "speed",
          label: "Speed",
          value: `${Math.round(speedInMph(reading.speed))}`,
          unit: "mph",
          spokenUnit: "miles per hour",
        },
        {
          id: "rpm",
          label: "RPM",
          value: `${Math.round(reading.rpm)}`,
          unit: null,
          spokenUnit: null,
        },
        {
          id: "throttle",
          label: "Throttle",
          value: reading.throttlePercent.toFixed(1),
          unit: "%",
          spokenUnit: "percent",
        },
        limit.kind === "known"
          ? {
              id: "limit",
              label: "Speed limit",
              value: `${limit.mph}`,
              unit: "mph",
              spokenUnit: "miles per hour",
            }
          : { id: "limit", label: "Speed limit", value: "--", unit: null, spokenUnit: null },
      ]}
    />
  );
}

/** The steps to get the adapter talking, shown only while nothing is connected. */
function SetupSteps() {
  return (
    <View testID="live-setup" className="mt-section">
      <SectionHeading
        testID="live-setup-heading"
        title="Get set up"
        subtitle="Live speed, RPM, and trip logging start once the adapter connects."
        className="mb-3"
      />
      {setupSteps.map((step, index) => (
        <View
          key={step}
          testID={`live-setup-step-${index + 1}`}
          accessible
          accessibilityLabel={`Step ${index + 1}. ${step}`}
          className={`min-h-14 flex-row items-center gap-3.5 border-border py-2.5 ${index > 0 ? "border-t-hairline" : ""}`}
        >
          <View className="size-8 items-center justify-center rounded-full bg-surface shadow-inset">
            <Text className="text-body font-bold tabular-nums text-text">{index + 1}</Text>
          </View>
          <Text className="flex-1 text-row text-text">{step}</Text>
        </View>
      ))}
    </View>
  );
}
