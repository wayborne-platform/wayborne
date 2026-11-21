import { useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";
import { type ArchiveRefusal, useTripList } from "@/features/drive";
import { pickAndImportTrips, shareTripArchive } from "@/features/sharing";
import { Icon, type IconName } from "@/ui/Icon";

/** "1 trip" or "3 trips". */
function trips(count: number) {
  return `${count} ${count === 1 ? "trip" : "trips"}`;
}

/** What the driver is told when a file is refused, one message per reason. */
function refusalMessage(refusal: ArchiveRefusal) {
  switch (refusal.reason) {
    case "not-an-archive":
      return "This is not a Wayborne trip archive.";
    case "legacy":
      return "This file is from the earlier Wayborne app. This version cannot import it yet.";
    case "newer-version":
      return `This archive is version ${refusal.version}, from a newer Wayborne. Update Wayborne before importing this file.`;
    case "malformed":
      return `The archive is damaged. ${refusal.problem}.`;
  }
}

/** Which operation runs, if any. Only one runs at a time. */
type Busy = "idle" | "importing" | "exporting";

/**
 * Settings' "Trip data" (legacy SettingsMenu.tsx): what a backup holds, how many trips are
 * stored, and "Import trips" and "Export all trips", which read "Importing..." and "Exporting..."
 * and disable both while one runs. An import ends in "Import complete" with how many trips were
 * added and kept, or "Import failed" with the reason, which includes a trip being open; a failed
 * export in "Export failed".
 */
export function TripDataSection() {
  const list = useTripList();
  const [busy, setBusy] = useState<Busy>("idle");

  const runImport = async () => {
    setBusy("importing");
    const outcome = await pickAndImportTrips();
    setBusy("idle");
    switch (outcome.status) {
      case "cancelled":
        return;
      case "imported":
        Alert.alert(
          "Import complete",
          `${trips(outcome.added)} added. ${outcome.kept} existing ${outcome.kept === 1 ? "trip" : "trips"} kept.`,
        );
        return;
      case "refused":
        Alert.alert("Import failed", refusalMessage(outcome.refusal));
        return;
      case "trip-open":
        Alert.alert("Import failed", "Finish the current trip before importing trips.");
        return;
      case "failed":
        Alert.alert("Import failed", outcome.message);
        return;
    }
  };

  const runExport = async () => {
    setBusy("exporting");
    const result = await shareTripArchive({ kind: "history" });
    setBusy("idle");
    if (!result.ok) Alert.alert("Export failed", result.message);
  };

  return (
    <View testID="settings-trip-data" className="mb-5">
      <Text accessibilityRole="header" className="mb-1.5 text-row font-medium text-text">
        Trip data
      </Text>
      <Text className="text-caption text-text-secondary">
        Back up all trips on this device. Imports add missing trips and keep existing copies.
      </Text>
      <Text testID="settings-trip-data-status" className="text-caption text-text-secondary">
        {list.status === "loading"
          ? "Opening trip data..."
          : list.status === "failed"
            ? list.message
            : `${trips(list.total)} stored.`}
      </Text>
      <View className="mb-3.75 flex-row justify-center gap-7.5">
        <OutlinedButton
          testID="settings-import-trips"
          icon="file-import-outline"
          label={busy === "importing" ? "Importing..." : "Import trips"}
          disabled={busy !== "idle"}
          onPress={() => void runImport()}
        />
        <OutlinedButton
          testID="settings-export-trips"
          icon="file-export-outline"
          label={busy === "exporting" ? "Exporting..." : "Export all trips"}
          disabled={busy !== "idle"}
          onPress={() => void runExport()}
        />
      </View>
    </View>
  );
}

/** The legacy Settings button: a card with a glowing primary outline, a 24pt icon and a label. */
function OutlinedButton({
  testID,
  icon,
  label,
  disabled,
  onPress,
}: {
  testID: string;
  icon: IconName;
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, busy: disabled }}
      disabled={disabled}
      onPress={onPress}
      className="flex-row items-center rounded-chip border-outline border-primary bg-card px-3 py-2 shadow-glow active:opacity-60"
    >
      <Icon name={icon} className="text-icon-lg text-primary" />
      <Text className="ml-2.5 text-row text-text">{label}</Text>
    </Pressable>
  );
}
