import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { FoundCode } from "@/features/adapter";
import { Icon } from "@/ui/Icon";
import { checkTroubleCodes, lastReport, useCheckEngine } from "./checkEngine";
import { bySeverity } from "./explain";
import { TroubleCodesSheet } from "./TroubleCodesSheet";

/** The line under a code that is not confirmed yet (legacy TroubleCodeAlertCard.tsx statusNote). */
function kindNote(found: FoundCode) {
  if (found.kinds.includes("stored")) return null;
  if (found.kinds.includes("pending")) return "Pending: not confirmed yet";
  return "Permanent: clears once the car confirms the fix";
}

/**
 * Live's check engine alert (legacy components/TroubleCodeAlertCard.tsx), shown only while the
 * last check found the lamp on, connected or not: each code with its title, most urgent first as
 * on the sheet, the codes the car
 * has not confirmed yet in amber with a note, "Details and parts" to open the trouble codes sheet,
 * and "Scan again". It keeps the legacy card's own geometry: 90% wide, 10pt corners, a red border.
 * Screen readers hear it as an alert. Parts have testIDs under `live-codes`.
 */
export function CheckEngineCard() {
  const state = useCheckEngine((checkEngine) => checkEngine);
  const report = lastReport(state);
  const reading = state.status === "reading";
  const [open, setOpen] = useState(false);
  const openDetails = () => {
    setOpen(true);
    void checkTroubleCodes();
  };
  return (
    <>
      {report?.lamp === "on" ? (
        <View
          testID="live-codes"
          accessibilityRole="alert"
          className="mb-4 w-9/10 self-center rounded-tile border border-error bg-card p-4 shadow-raised"
        >
          <View className="mb-1.5 flex-row items-center gap-2">
            <Icon name="engine" className="text-icon-md text-error-text" />
            <Text testID="live-codes-title" className="text-headline font-bold text-error-text">
              Check engine light is on
            </Text>
          </View>
          {report.status === "codes" ? (
            bySeverity(report.codes).map(({ found, explanation: { title } }, index) => {
              const note = kindNote(found);
              return (
                <Pressable
                  key={found.code}
                  testID={`live-codes-row-${index}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${found.code}, ${title}. Show details`}
                  onPress={openDetails}
                  className={`flex-row items-start gap-2.5 py-2.5 active:opacity-60 ${index > 0 ? "border-t-hairline border-border" : ""}`}
                >
                  <View
                    className={`rounded-chip px-1.75 py-1 ${found.kinds.includes("stored") ? "bg-error-chip" : "bg-warning-chip"}`}
                  >
                    <Text className="font-mono text-caption font-bold text-text">{found.code}</Text>
                  </View>
                  <View className="flex-1">
                    <Text className="text-subtitle font-semibold text-text">{title}</Text>
                    {note === null ? null : (
                      <Text
                        testID={`live-codes-row-${index}-note`}
                        className="mt-0.5 text-small text-text-secondary"
                      >
                        {note}
                      </Text>
                    )}
                  </View>
                </Pressable>
              );
            })
          ) : (
            <Text testID="live-codes-empty" className="mt-1 text-caption text-text-secondary">
              The car did not list a code. A shop scan tool may still read it.
            </Text>
          )}
          <View className="mt-2 flex-row items-center justify-between gap-2.5">
            <Pressable
              testID="live-codes-details"
              accessibilityRole="button"
              onPress={openDetails}
              className="py-2 active:opacity-60"
            >
              <Text className="text-caption font-semibold text-primary">Details and parts</Text>
            </Pressable>
            <Pressable
              testID="live-codes-again"
              accessibilityRole="button"
              accessibilityLabel="Scan again"
              accessibilityState={{ disabled: reading, busy: reading }}
              disabled={reading}
              onPress={() => void checkTroubleCodes()}
              className="min-w-24 items-center rounded-chip border border-primary px-3 py-2 active:opacity-60"
            >
              {reading ? (
                <Icon name="progress-clock" className="text-icon-xs text-primary" />
              ) : (
                <Text className="text-caption font-semibold text-primary">Scan again</Text>
              )}
            </Pressable>
          </View>
        </View>
      ) : null}
      <TroubleCodesSheet visible={open} onClose={() => setOpen(false)} />
    </>
  );
}
