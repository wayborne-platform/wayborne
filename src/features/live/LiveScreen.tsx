import { type ReactNode, useState } from "react";
import { Text, View } from "react-native";
import {
  type AdapterState,
  type Reading,
  retryAdapter,
  searchForAdapters,
  speedInMph,
  useAdapter,
} from "@/features/adapter";
import { CheckEngineCard } from "@/features/diagnostics";
import { type PostedLimit, useSpeedLimit } from "@/features/location";
import { PillButton } from "@/ui/PillButton";
import { ReadoutGrid } from "@/ui/ReadoutGrid";
import { Screen, ScreenTitle } from "@/ui/Screen";
import { SectionHeading } from "@/ui/SectionHeading";
import { StatusPanel } from "@/ui/StatusPanel";
import { describeError } from "./connectionCopy";
import { LocationCard } from "./LocationCard";
import { PairingSheet } from "./PairingSheet";
import { SpeedChart } from "./SpeedChart";

const setupSteps = [
  "Plug the WiCAN into the OBD-II port.",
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
 * readouts and speed chart, against the limit while one is known, while readings arrive.
 * Rendered by the `app/live.tsx` route.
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
      <View className="mb-4 pt-2">
        <ScreenTitle testID="live-title">Live</ScreenTitle>
      </View>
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
          message="Pair a WiCAN adapter to start live data and trip logging."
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
