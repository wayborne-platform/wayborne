import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  type AdapterState,
  type CanProtocol,
  forgetAdapter,
  retryAdapter,
  useAdapter,
} from "@/features/adapter";
import { Icon, type IconName } from "@/ui/Icon";
import { PillButton } from "@/ui/PillButton";
import { Sheet } from "@/ui/Sheet";
import { problemMessage } from "./connectionCopy";

/** Where one check stands, with the legacy icon, colour and the word screen readers hear. */
const checkLooks = {
  pass: { icon: "check-circle", tone: "text-success-text", word: "Passed" },
  test: { icon: "progress-clock", tone: "text-warning-text", word: "Testing" },
  fail: { icon: "alert-circle", tone: "text-error-text", word: "Failed" },
  wait: { icon: "circle-outline", tone: "text-text-muted", word: "Not checked" },
} as const satisfies Record<string, { icon: IconName; tone: string; word: string }>;

type CheckState = keyof typeof checkLooks;

/** One numbered check: a well with its number, title, detail and state icon. */
function CheckRow({
  testID,
  index,
  title,
  detail,
  state,
}: {
  testID: string;
  index: string;
  title: string;
  detail: string;
  state: CheckState;
}) {
  const look = checkLooks[state];
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={`${index}. ${title}. ${detail}. ${look.word}.`}
      className="min-h-16 flex-row items-center gap-3 rounded-button bg-surface px-3.5 py-3 shadow-inset"
    >
      <Text className="text-small font-semibold text-text-muted">{index}</Text>
      <View className="flex-1">
        <Text className="text-body font-semibold text-text">{title}</Text>
        <Text className="mt-0.5 text-small text-text-secondary">{detail}</Text>
      </View>
      <Icon name={look.icon} className={`text-icon-sm ${look.tone}`} />
    </View>
  );
}

/** The adapter check's detail and state for the session's state (legacy ConnectionTroubleshooterModal). */
function adapterCheck(state: AdapterState): { detail: string; state: CheckState } {
  switch (state.status) {
    case "ready":
      return { detail: "Paired and encrypted", state: "pass" };
    case "connecting":
    case "initialising":
      return { detail: "Pairing or reconnecting", state: "test" };
    case "waiting":
      return {
        detail: state.scanning
          ? "Scanning for the saved adapter"
          : "Saved, waiting for it to power on",
        state: "wait",
      };
    case "disconnected":
    case "unavailable":
      return { detail: "No active adapter", state: "wait" };
  }
}

/** The result of the last "Run connection checks", or none run yet. */
type RunResult =
  | { status: "idle" }
  | { status: "running" }
  | { status: "passed"; protocol: CanProtocol }
  | { status: "failed"; message: string };

/**
 * The legacy connection troubleshooter (components/ConnectionTroubleshooterModal.tsx), a sheet
 * over the pairing sheet: Bluetooth access, the adapter, and the vehicle protocol. "Run
 * connection checks" connects the saved adapter now, which runs ELM327 setup and protocol
 * detection; "Forget saved adapter" disconnects and forgets it. Parts have testIDs under
 * `troubleshooter`.
 */
export function Troubleshooter({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const state = useAdapter((adapter) => adapter.state);
  const saved = useAdapter((adapter) => adapter.saved);
  const bluetooth = useAdapter((adapter) => adapter.bluetooth);
  const [run, setRun] = useState<RunResult>({ status: "idle" });
  const adapter = adapterCheck(state);
  const adapterName =
    state.status === "disconnected" || state.status === "unavailable"
      ? (saved?.name ?? "WayCAN adapter")
      : state.adapter;

  const close = () => {
    setRun({ status: "idle" });
    onClose();
  };

  const runChecks = async () => {
    setRun({ status: "running" });
    const outcome = await retryAdapter();
    if (outcome.ok) setRun({ status: "passed", protocol: outcome.protocol });
    else
      setRun({
        status: "failed",
        message:
          outcome.problem === null
            ? "Connect a WayCAN adapter first."
            : problemMessage(outcome.problem),
      });
  };

  const forget = () => {
    forgetAdapter();
    close();
  };

  const protocolCheck: { detail: string; state: CheckState } =
    run.status === "passed"
      ? { detail: `Protocol ${run.protocol} returned PID data`, state: "pass" }
      : run.status === "running"
        ? { detail: "Not tested", state: "test" }
        : run.status === "failed"
          ? { detail: "No valid ECU response", state: "fail" }
          : { detail: "Not tested", state: "wait" };

  return (
    <Sheet
      testID="troubleshooter"
      visible={visible}
      onClose={close}
      title="Check the connection"
      subtitle="Wayborne tests Bluetooth, WayCAN, and the vehicle before live data starts."
      closeLabel="Close connection checks"
    >
      <View className="gap-2.5">
        <CheckRow
          testID="troubleshooter-bluetooth"
          index="01"
          title="Bluetooth access"
          detail={bluetooth?.status === "on" ? "Nearby devices allowed" : "Bluetooth unavailable"}
          state={bluetooth?.status === "on" ? "pass" : "wait"}
        />
        <CheckRow testID="troubleshooter-adapter" index="02" title={adapterName} {...adapter} />
        <CheckRow
          testID="troubleshooter-protocol"
          index="03"
          title="Vehicle protocol"
          {...protocolCheck}
        />
      </View>

      {run.status === "failed" ? (
        <Text
          testID="troubleshooter-error"
          accessibilityRole="alert"
          className="mt-3 text-caption text-error-text"
        >
          {run.message}
        </Text>
      ) : null}

      <View className="mt-4 flex-row">
        <PillButton
          testID="troubleshooter-run"
          label="Run connection checks"
          busyLabel="Running checks"
          icon="autorenew"
          variant="accent"
          busy={run.status === "running"}
          onPress={() => void runChecks()}
        />
      </View>
      <Pressable
        testID="troubleshooter-forget"
        accessibilityRole="button"
        onPress={forget}
        className="mt-3 min-h-11 items-center justify-center rounded-tile border border-error active:opacity-60"
      >
        <Text className="text-body font-semibold text-error-text">Forget saved adapter</Text>
      </Pressable>
    </Sheet>
  );
}
