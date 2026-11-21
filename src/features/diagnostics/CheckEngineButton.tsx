import { useState } from "react";
import { HeaderIconButton } from "@/ui/HeaderIconButton";
import { checkTroubleCodes, lastReport, useCheckEngine } from "./checkEngine";
import { TroubleCodesSheet } from "./TroubleCodesSheet";

/**
 * Home's check engine header button (legacy HomeHeader.tsx): the engine glyph, with the red dot
 * while the last check found codes, opening the trouble codes sheet and a check. Screen readers
 * hear "Check engine codes" or "Check engine codes, 2 found". It never reads the car by itself.
 * `onSetUpAdapter` is what the sheet's "Set up adapter" link opens while no adapter is connected.
 */
export function CheckEngineButton({ onSetUpAdapter }: { onSetUpAdapter: () => void }) {
  const count = useCheckEngine((state) => {
    const report = lastReport(state);
    return report?.status === "codes" ? report.codes.length : 0;
  });
  const [open, setOpen] = useState(false);
  return (
    <>
      <HeaderIconButton
        testID="home-codes"
        icon="engine-outline"
        accessibilityLabel={count > 0 ? `Check engine codes, ${count} found` : "Check engine codes"}
        badge={count > 0}
        onPress={() => {
          setOpen(true);
          void checkTroubleCodes();
        }}
      />
      <TroubleCodesSheet
        visible={open}
        onClose={() => setOpen(false)}
        onSetUpAdapter={() => {
          setOpen(false);
          onSetUpAdapter();
        }}
      />
    </>
  );
}
