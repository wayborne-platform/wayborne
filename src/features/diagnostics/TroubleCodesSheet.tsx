import { type ReactNode, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import type { CheckEngineReport, FoundCode, TroubleCodeKind } from "@/features/adapter";
import { Icon, type IconName } from "@/ui/Icon";
import { Sheet } from "@/ui/Sheet";
import { type CheckEngine, checkTroubleCodes, lastReport, useCheckEngine } from "./checkEngine";
import { bySeverity, type CodeExplanation, type Severity } from "./explain";

/** How each list reads after a code (legacy TroubleCodesSheet.tsx STATUS_LABELS). */
const kindLabels = {
  stored: "Confirmed",
  pending: "Pending",
  permanent: "Permanent",
} as const satisfies Record<TroubleCodeKind, string>;

/** "8:12 AM", the time a check finished, as the legacy footer shows it. */
function checkTime(report: CheckEngineReport) {
  return new Date(report.checkedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** "Light on · 3 codes", "Light off · 1 code", or "2 codes" when the lamp went unread (legacy scanSubtitle). */
function codesSubtitle(report: Extract<CheckEngineReport, { status: "codes" }>) {
  const count = report.codes.length;
  const codes = count === 1 ? "1 code" : `${count} codes`;
  return report.lamp === "unknown" ? codes : `Light ${report.lamp} · ${codes}`;
}

/**
 * The legacy trouble codes sheet (components/TroubleCodesSheet.tsx), read-only on purpose: it never
 * offers to clear codes, which would also hide a fault a mechanic needs to see. It shows every
 * state of the check: reading, not connected, a failed read, a car that did not answer, no codes,
 * and the codes found, most urgent first, with their severity, kinds and likely fix, each opening
 * to its meaning and likely parts. The footer says when the
 * shown report was checked and has "Check again". Whoever opens it starts a check
 * (`checkTroubleCodes`), as the legacy sheet did on every open. Parts have testIDs under `codes`.
 * With `onSetUpAdapter` (Home's sheet only, as in the legacy app) the not-connected state adds a
 * "Set up adapter" link that calls it.
 */
export function TroubleCodesSheet({
  visible,
  onClose,
  onSetUpAdapter = null,
}: {
  visible: boolean;
  onClose: () => void;
  onSetUpAdapter?: (() => void) | null;
}) {
  const state = useCheckEngine((checkEngine) => checkEngine);
  const report = lastReport(state);
  const reading = state.status === "reading";
  return (
    <Sheet
      testID="codes"
      visible={visible}
      onClose={onClose}
      title="Check engine"
      subtitle={
        report?.status === "codes" ? codesSubtitle(report) : "Fault codes from your car's computer"
      }
      closeLabel="Close"
      icon={{
        name: "engine-outline",
        className: `text-icon-sheet ${report?.lamp === "on" ? "text-error-text" : "text-primary"}`,
      }}
      surface="page"
    >
      <ScrollView className="shrink grow-0" showsVerticalScrollIndicator={false}>
        <Content state={state} onSetUpAdapter={onSetUpAdapter} />
      </ScrollView>
      <View className="flex-row items-center justify-between gap-3 pt-3">
        <Text
          testID="codes-checked"
          numberOfLines={2}
          className="flex-1 text-caption text-text-secondary"
        >
          {report === null
            ? ""
            : state.status === "failed"
              ? `Couldn't refresh. Showing ${checkTime(report)}.`
              : `Checked ${checkTime(report)}`}
        </Text>
        <Pressable
          testID="codes-again"
          accessibilityRole="button"
          accessibilityLabel={reading ? "Reading codes" : "Check again"}
          accessibilityState={{ disabled: reading, busy: reading }}
          disabled={reading}
          onPress={() => void checkTroubleCodes()}
          className="min-h-10 min-w-30 items-center justify-center rounded-button border border-primary px-3.5 active:opacity-60"
        >
          {reading ? (
            <Icon name="progress-clock" className="text-icon-sm text-primary" />
          ) : (
            <Text className="text-body font-semibold text-primary">Check again</Text>
          )}
        </Pressable>
      </View>
    </Sheet>
  );
}

/** The sheet's body for each state, from the first read that failed to the codes found. */
function Content({
  state,
  onSetUpAdapter,
}: {
  state: CheckEngine;
  onSetUpAdapter: (() => void) | null;
}) {
  const report = lastReport(state);
  if (state.status === "failed" && report === null)
    return state.failure.reason === "not-connected" ? (
      <StateMessage
        icon="bluetooth-off"
        iconClassName="text-text-secondary"
        title="Connect your adapter"
        body="Plug in your WayCAN and turn the ignition on, then try again."
      >
        {onSetUpAdapter === null ? null : (
          <Pressable
            testID="codes-setup-adapter"
            accessibilityRole="button"
            onPress={onSetUpAdapter}
            className="py-2 active:opacity-60"
          >
            <Text className="text-body font-semibold text-primary">Set up adapter</Text>
          </Pressable>
        )}
      </StateMessage>
    ) : (
      <StateMessage
        icon="alert-circle-outline"
        iconClassName="text-text-secondary"
        title="Couldn't read codes"
        body="The adapter stopped answering. Make sure the ignition is on and try again."
      />
    );
  if (report === null)
    return (
      <StateMessage
        icon="progress-clock"
        iconClassName="text-primary"
        title="Reading your car's computer"
        body="Keep the ignition on. This takes a few seconds."
      />
    );
  switch (report.status) {
    case "no-answer":
      return (
        <StateMessage
          icon="help-circle-outline"
          iconClassName="text-text-secondary"
          title="Your car didn't answer"
          body="The adapter is connected, but the car's computer didn't return its codes. Try again with the engine running."
        />
      );
    case "clear":
      return (
        <StateMessage
          icon="check-circle-outline"
          iconClassName="text-success"
          title="No trouble codes"
          body={`Your car's computer isn't reporting any faults.${report.lamp === "off" ? " Check-engine light is off." : ""}`}
        />
      );
    case "codes":
      return <CodeList codes={report.codes} />;
  }
}

/**
 * A centred state: a 36pt glyph, a title and a line under it, then `children`, such as a link.
 * Screen readers hear the title and the line as one element, testID `codes-state`.
 */
function StateMessage({
  icon,
  iconClassName,
  title,
  body,
  children = null,
}: {
  icon: IconName;
  iconClassName: string;
  title: string;
  body: string;
  children?: ReactNode;
}) {
  return (
    <View className="items-center px-3 py-5">
      <View
        testID="codes-state"
        accessible
        accessibilityLabel={`${title}. ${body}`}
        className="items-center gap-1.5"
      >
        <Icon name={icon} className={`text-icon-message ${iconClassName}`} />
        <Text className="text-center text-headline font-semibold text-text">{title}</Text>
        <Text className="text-center text-subtitle text-text-secondary">{body}</Text>
      </View>
      {children}
    </View>
  );
}

/** Each severity's word, its readable colour and its chip tint (legacy TroubleCodesSheet.tsx severityLabel). */
const severityLooks = {
  high: { label: "Fix soon", text: "text-error-text", chip: "bg-severity-high-chip" },
  medium: { label: "Get it checked", text: "text-warning-text", chip: "bg-severity-medium-chip" },
  low: { label: "Low priority", text: "text-success-text", chip: "bg-severity-low-chip" },
} as const satisfies Record<Severity, { label: string; text: string; chip: string }>;

/** The codes in one raised panel, most urgent first, one open at a time, then the legacy footnote. */
function CodeList({ codes }: { codes: readonly FoundCode[] }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const sorted = bySeverity(codes);
  return (
    <View className="gap-2.5 px-0.5 pb-1">
      <View className="rounded-dialog bg-card px-3.5 shadow-raised">
        {sorted.map(({ found, explanation }, index) => (
          <CodeRow
            key={found.code}
            testID={`codes-row-${index}`}
            found={found}
            explanation={explanation}
            last={index === sorted.length - 1}
            expanded={expanded === found.code}
            onToggle={() => setExpanded(expanded === found.code ? null : found.code)}
          />
        ))}
      </View>
      <Text className="text-center text-small text-text-secondary">
        Likely causes, not a diagnosis. Have a mechanic confirm before you buy parts.
      </Text>
    </View>
  );
}

/**
 * One code: a chip tinted by its severity, its title, the severity word and the lists it is in
 * ("Fix soon · Confirmed, Permanent"), and the part most likely to fix it. Pressing it opens the
 * plain-language meaning and every likely part, most common first. Screen readers hear
 * "P0302, Cylinder 2 misfire" and whether it is open. Parts have testIDs `<testID>-title`,
 * `-meta`, `-fix`, `-meaning` and `-part-<n>` from 1.
 */
function CodeRow({
  testID,
  found,
  explanation,
  last,
  expanded,
  onToggle,
}: {
  testID: string;
  found: FoundCode;
  explanation: CodeExplanation;
  last: boolean;
  expanded: boolean;
  onToggle: () => void;
}) {
  const { title, meaning, parts, severity } = explanation;
  const look = severity === "unknown" ? null : severityLooks[severity];
  const kinds = found.kinds.map((kind) => kindLabels[kind]).join(", ");
  const [likelyFix] = parts;
  return (
    <View className={`py-3 ${last ? "" : "border-b-hairline border-text-muted"}`}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={`${found.code}, ${title}`}
        accessibilityState={{ expanded }}
        onPress={onToggle}
        className="flex-row items-start gap-3 active:opacity-60"
      >
        <View className={`rounded-chip px-2 py-1 ${look?.chip ?? "bg-code-chip"}`}>
          <Text className="text-subtitle font-bold tracking-code tabular-nums text-text">
            {found.code}
          </Text>
        </View>
        <View className="min-w-0 flex-1 gap-0.5">
          <Text testID={`${testID}-title`} className="text-body font-semibold text-text">
            {title}
          </Text>
          <Text testID={`${testID}-meta`} className="text-caption text-text-secondary">
            {look === null ? null : (
              <Text className={`font-semibold ${look.text}`}>{`${look.label} · `}</Text>
            )}
            {kinds}
          </Text>
          {likelyFix !== undefined && !expanded ? (
            <Text
              testID={`${testID}-fix`}
              numberOfLines={1}
              className="text-caption text-text-secondary"
            >
              Likely fix: {likelyFix}
            </Text>
          ) : null}
        </View>
        <Icon
          name={expanded ? "chevron-up" : "chevron-down"}
          className="text-icon-md text-text-secondary"
        />
      </Pressable>
      {expanded ? (
        <View className="mt-2.5 gap-1.5 pl-0.5">
          <Text testID={`${testID}-meaning`} className="text-subtitle text-text-secondary">
            {meaning}
          </Text>
          {parts.length === 0 ? null : (
            <>
              <Text className="mt-1 text-small font-semibold tracking-heading text-text uppercase">
                Likely fixes, most common first
              </Text>
              {parts.map((part, index) => (
                <View key={part} className="flex-row items-start gap-2.5">
                  <Text className="w-3.5 text-center text-subtitle font-bold text-primary">
                    {index + 1}
                  </Text>
                  <Text
                    testID={`${testID}-part-${index + 1}`}
                    className="flex-1 text-subtitle text-text"
                  >
                    {part}
                  </Text>
                </View>
              ))}
            </>
          )}
        </View>
      ) : null}
    </View>
  );
}
