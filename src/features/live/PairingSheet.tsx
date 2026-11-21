import { useState } from "react";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import {
  type AdapterId,
  connectAdapter,
  type Discovery,
  type ListedAdapter,
  searchForAdapters,
  useAdapter,
} from "@/features/adapter";
import { AdapterRow } from "@/ui/AdapterRow";
import { Icon } from "@/ui/Icon";
import { PillButton } from "@/ui/PillButton";
import { Sheet } from "@/ui/Sheet";
import { problemMessage } from "./connectionCopy";
import { Troubleshooter } from "./Troubleshooter";

/** The adapters a search heard so far, none before one ran or while Bluetooth refuses it. */
function adaptersOf(discovery: Discovery): readonly ListedAdapter[] {
  return discovery.status === "scanning" || discovery.status === "stopped"
    ? discovery.adapters
    : [];
}

/**
 * The legacy pairing sheet (components/AdapterSelectionModal.tsx): the adapters an 8 s search
 * hears, the saved one first, then by signal; choosing one connects it and closes the sheet once
 * it is set up. It shows every state of the search: scanning, found, none found, connecting, a
 * failed connect, Bluetooth off, and permission needed. Whoever opens it starts the search
 * (`searchForAdapters`). "Troubleshoot pairing" stacks the connection checks over it. Parts have
 * testIDs under `pairing`.
 */
export function PairingSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const discovery = useAdapter((adapter) => adapter.discovery);
  const [connecting, setConnecting] = useState<AdapterId | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [troubleshooting, setTroubleshooting] = useState(false);
  const adapters = adaptersOf(discovery);
  const scanning = discovery.status === "scanning";
  const error =
    connectError ??
    (discovery.status === "blocked"
      ? problemMessage(discovery.problem)
      : discovery.status === "stopped"
        ? discovery.failure
        : null);

  const close = () => {
    setConnectError(null);
    setTroubleshooting(false);
    onClose();
  };

  const scan = () => {
    setConnectError(null);
    void searchForAdapters();
  };

  const connect = async (adapter: ListedAdapter) => {
    setConnecting(adapter.id);
    setConnectError(null);
    const outcome = await connectAdapter(adapter);
    setConnecting(null);
    if (outcome.ok) close();
    else if (outcome.problem !== null) {
      const message = problemMessage(outcome.problem);
      setConnectError(message);
      Alert.alert(
        "Could not connect",
        `${message} Check that WayCAN uses ELM327 mode and BLE is enabled.`,
      );
    }
  };

  return (
    <Sheet
      testID="pairing"
      visible={visible}
      onClose={close}
      title="Nearby adapters"
      subtitle="Select the WayCAN installed in this vehicle."
      closeLabel="Close adapter setup"
    >
      <View className="mb-2.5 flex-row items-center justify-between">
        <Text testID="pairing-count" className="text-row font-bold text-text">
          {adapters.length} found
        </Text>
        <View className="flex-row items-center gap-1.5">
          {scanning ? <Icon name="radar" className="text-icon-2xs text-primary" /> : null}
          <Text
            testID="pairing-scan-state"
            className={`text-caption font-semibold ${scanning ? "text-primary" : "text-text-secondary"}`}
          >
            {scanning ? "Scanning" : "Scan stopped"}
          </Text>
        </View>
      </View>

      <ScrollView
        className="h-adapter-list"
        contentContainerClassName="grow gap-2.5 pb-1"
        showsVerticalScrollIndicator={false}
      >
        {adapters.map((adapter, index) => (
          <AdapterRow
            key={adapter.id}
            testID={`pairing-adapter-${index}`}
            name={adapter.label}
            rssi={adapter.rssi}
            saved={adapter.saved}
            connecting={connecting === adapter.id}
            disabled={connecting !== null}
            onPress={() => void connect(adapter)}
          />
        ))}
        {adapters.length === 0 ? (
          <View
            testID="pairing-empty"
            accessible
            accessibilityLabel={`${scanning ? "Looking for WayCAN" : "No adapter found"}. Turn on the vehicle. Confirm that WayCAN BLE is enabled, then scan again.`}
            className="flex-1 items-center justify-center gap-2 px-4"
          >
            <Icon
              name={scanning ? "bluetooth-audio" : "bluetooth-off"}
              className="text-icon-dial text-text-muted"
            />
            <Text testID="pairing-empty-title" className="text-body font-semibold text-text">
              {scanning ? "Looking for WayCAN" : "No adapter found"}
            </Text>
            <Text className="max-w-75 text-center text-caption text-text-secondary">
              Turn on the vehicle. Confirm that WayCAN BLE is enabled, then scan again.
            </Text>
          </View>
        ) : null}
      </ScrollView>

      {error === null ? null : (
        <Text
          testID="pairing-error"
          accessibilityRole="alert"
          className="mt-3 text-caption text-error-text"
        >
          {error}
        </Text>
      )}

      <View className="mt-4 flex-row">
        <PillButton
          testID="pairing-scan"
          label="Scan again"
          busyLabel="Scanning"
          icon="radar"
          variant="accent"
          busy={scanning}
          accessibilityLabel="Scan again for adapters"
          onPress={scan}
        />
      </View>
      <Pressable
        testID="pairing-troubleshoot"
        accessibilityRole="button"
        onPress={() => setTroubleshooting(true)}
        className="mt-1.5 min-h-11 items-center justify-center active:opacity-60"
      >
        <Text className="text-caption font-semibold text-text-secondary">Troubleshoot pairing</Text>
      </Pressable>

      <Troubleshooter visible={troubleshooting} onClose={() => setTroubleshooting(false)} />
    </Sheet>
  );
}
