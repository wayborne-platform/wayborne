import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { loadTripDetail, type TripDetail, tripDurationMinutes } from "@/features/drive";
import type { CoachingTip, FactorKey } from "@/features/score";
import { ShareCardHost, shareTripArchive, shareTripCard } from "@/features/sharing";
import { bandStyles } from "@/ui/band";
import { ExpandableRow } from "@/ui/ExpandableRow";
import { Icon, type IconName } from "@/ui/Icon";
import { MetricTiles } from "@/ui/MetricTiles";
import { ScoreDial } from "@/ui/ScoreDial";
import { SectionHeading } from "@/ui/SectionHeading";
import { StatGrid } from "@/ui/StatGrid";
import {
  deductionTime,
  formatDistance,
  formatDuration,
  formatPercent,
  formatPoints,
  formatWhen,
  tripStats,
  tripTitle,
} from "./format";
import { StateMessage } from "./StateMessage";
import { TripHabits } from "./TripHabits";

const factorIcons = {
  speed: "speedometer",
  smoothDriving: "flash",
  braking: "car-brake-hold",
  awareness: "shield-check",
} as const satisfies Record<FactorKey, IconName>;

const toneClasses = {
  positive: "text-success",
  focus: "text-warning",
  risk: "text-error",
} as const satisfies Record<CoachingTip["tone"], string>;

/** Back to the list: the screen under this one, or the Trips tab when the link opened the app here. */
function close() {
  if (router.canGoBack()) router.back();
  else router.replace("/trips");
}

/**
 * The trip screen, opened from a trip row or a `/trip/<id>` link above the tabs. It reads the
 * trip once when it opens and shows the legacy trip detail: the score dial and blurb, duration,
 * distance and events, "View on map", "Share" and "Export data", the score breakdown whose factors open to
 * their deductions, driving habits, coaching, and trip stats. A malformed or unknown id shows a not-found state. The close
 * control and Android back return to the list. Rendered by `app/trip/[id].tsx`.
 */
export function TripScreen() {
  const { id } = useLocalSearchParams<"/trip/[id]">();
  const [detail] = useState(() => loadTripDetail(typeof id === "string" ? id : ""));
  return (
    <View testID="trip-screen" className="flex-1 bg-background pt-safe">
      <View className="flex-row items-center border-b-hairline border-border px-3 py-2">
        <Pressable
          testID="trip-close"
          accessibilityRole="button"
          accessibilityLabel="Close trip details"
          onPress={close}
          className="size-11 items-center justify-center active:opacity-60"
        >
          <View className="size-7.5 items-center justify-center rounded-full bg-surface">
            <Icon name="close" className="text-icon-xs text-text-secondary" />
          </View>
        </Pressable>
        <View className="min-w-0 flex-1 items-center">
          {detail.status === "found" ? (
            <>
              <Text
                testID="trip-title"
                accessibilityRole="header"
                numberOfLines={1}
                className="text-headline font-semibold text-text"
              >
                {tripTitle(detail.trip)}
              </Text>
              <Text testID="trip-when" className="mt-0.5 text-caption text-text-secondary">
                {formatWhen(detail.trip.startedAt, new Date(detail.readAt))}
              </Text>
            </>
          ) : null}
        </View>
        <View className="w-11" />
      </View>
      {detail.status === "found" ? (
        <TripBody detail={detail} />
      ) : detail.status === "not-found" ? (
        <StateMessage
          testID="trip-not-found"
          icon="road-variant"
          iconClassName="text-text-muted"
          title="Trip not found"
          body="This trip is not on this phone. The link may be wrong, or the trip was removed."
        />
      ) : (
        <StateMessage
          testID="trip-error"
          icon="alert-circle-outline"
          iconClassName="text-error"
          title="Trip unavailable"
          body={detail.message}
        />
      )}
    </View>
  );
}

/**
 * The legacy actions under the quick stats: "View on map", which opens the trip map over this
 * screen, then a row of "Share", which shares the trip's share card image, and "Export data",
 * which shares the trip as an archive file. Each of those reads "Opening..." while it runs and
 * alerts with the legacy copy when it fails.
 */
function TripActions({ detail }: { detail: Extract<TripDetail, { status: "found" }> }) {
  const [sharing, setSharing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const { trip, score, route } = detail;

  const share = async () => {
    if (sharing) return;
    setSharing(true);
    const base = {
      startedAt: trip.startedAt,
      route,
      miles: trip.distance ?? 0,
      minutes: tripDurationMinutes(trip),
    };
    try {
      await shareTripCard(
        score.kind === "scored"
          ? {
              ...base,
              kind: "scored",
              score: score.score,
              band: score.band.name,
              eventCount: score.events.count,
            }
          : { ...base, kind: "unscored" },
      );
    } catch (error) {
      // Capture errors are native ("Failed to snapshot view tag 123"), so the detail goes to the log.
      console.warn("Could not share the trip card:", error);
      Alert.alert("Unable to share", "The trip image could not be shared.");
    } finally {
      setSharing(false);
    }
  };

  const exportTrip = async () => {
    if (exporting) return;
    setExporting(true);
    const result = await shareTripArchive({ kind: "trip", id: trip.id });
    setExporting(false);
    if (!result.ok) Alert.alert("Export failed", result.message);
  };

  return (
    <>
      <Pressable
        testID="trip-view-map"
        accessibilityRole="button"
        onPress={() => router.push({ pathname: "/trip/[id]/map", params: { id: trip.id } })}
        className="mt-4 mb-2.5 min-h-12.5 flex-row items-center justify-center gap-2 rounded-button bg-primary shadow-accent active:opacity-60"
      >
        <Icon name="map" className="text-icon-sm text-primary-on" />
        <Text className="text-headline font-semibold text-primary-on">View on map</Text>
      </Pressable>
      <View className="flex-row gap-2.5">
        <ActionButton
          testID="trip-share"
          icon="share-variant-outline"
          label={sharing ? "Opening..." : "Share"}
          accessibilityLabel="Share trip summary"
          busy={sharing}
          onPress={() => void share()}
        />
        <ActionButton
          testID="trip-export"
          icon="file-export-outline"
          label={exporting ? "Opening..." : "Export data"}
          accessibilityLabel="Export trip data"
          busy={exporting}
          onPress={() => void exportTrip()}
        />
        <ShareCardHost />
      </View>
    </>
  );
}

/** A raised button with a primary icon and label, 44pt high, sharing its row (legacy shareCta). */
function ActionButton({
  testID,
  icon,
  label,
  accessibilityLabel,
  busy,
  onPress,
}: {
  testID: string;
  icon: IconName;
  label: string;
  accessibilityLabel: string;
  busy: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      className="min-h-11 flex-1 flex-row items-center justify-center gap-1.5 rounded-button bg-card shadow-raised active:opacity-60"
    >
      <Icon name={icon} className="text-icon-xs text-primary" />
      <Text testID={`${testID}-label`} className="text-body font-semibold text-primary">
        {label}
      </Text>
    </Pressable>
  );
}

/** Everything under the header for a trip that was found. One factor is open at a time. */
function TripBody({ detail }: { detail: Extract<TripDetail, { status: "found" }> }) {
  const [openFactor, setOpenFactor] = useState<FactorKey | null>(null);
  const { trip, score } = detail;
  const tiles = [
    { id: "duration", label: "Duration", value: formatDuration(tripDurationMinutes(trip)) },
    { id: "distance", label: "Distance", value: formatDistance(trip.distance) },
    ...(score.kind === "scored"
      ? [{ id: "events", label: "Events", value: String(score.events.count) }]
      : []),
  ];
  return (
    <ScrollView
      testID="trip-scroll"
      className="flex-1"
      contentContainerClassName="p-page pb-safe-offset-9"
      showsVerticalScrollIndicator={false}
    >
      {score.kind === "scored" ? (
        <View className="flex-row items-center gap-5 py-1">
          <ScoreDial
            testID="trip-score-dial"
            title="Trip score"
            size="sm"
            score={score.score}
            band={score.band}
          />
          <View className="min-w-0 flex-1">
            <Text className="text-value font-bold text-text">Trip score</Text>
            <Text className="mt-1 text-caption text-text-secondary">
              Built from speed, acceleration, braking, high-speed exposure, night driving, and
              phone-pickup signals.
            </Text>
          </View>
        </View>
      ) : null}
      <MetricTiles testID="trip-quick-stats" tiles={tiles} className="mt-5" />
      <TripActions detail={detail} />
      {score.kind === "scored" ? (
        <>
          <SectionHeading
            testID="trip-breakdown-heading"
            title="Score breakdown"
            subtitle="Tap a factor to see what changed its score."
            className="mt-7 mb-3"
          />
          <View className="overflow-hidden rounded-panel bg-card shadow-raised">
            {detail.factors.map((factor, index) => {
              const expanded = openFactor === factor.key;
              const summary =
                factor.deductions.length === 0
                  ? "No deductions on this trip"
                  : `${factor.deductions.length} deduction${factor.deductions.length === 1 ? "" : "s"}`;
              const total =
                factor.points > 0 ? `-${formatPoints(factor.points)} points` : "0 points";
              return (
                <ExpandableRow
                  key={factor.key}
                  testID={`trip-factor-${factor.key}`}
                  icon={factorIcons[factor.key]}
                  title={factor.label}
                  description={factor.description}
                  value={String(factor.score)}
                  valueClassName={bandStyles[factor.band.name].text}
                  expanded={expanded}
                  onToggle={() => setOpenFactor(expanded ? null : factor.key)}
                  accessibilityLabel={`${factor.label} score ${factor.score}. ${expanded ? "Hide" : "Show"} score deductions.`}
                  divided={index > 0}
                >
                  <View className="mb-3.5 rounded-button bg-surface px-3.5 shadow-inset">
                    <View
                      testID={`trip-factor-${factor.key}-summary`}
                      accessible
                      accessibilityLabel={`${summary}. ${total}`}
                      className="min-h-9.5 flex-row items-center justify-between gap-2.5"
                    >
                      <Text className="flex-1 text-caption text-text-secondary">{summary}</Text>
                      <Text
                        className={`text-caption font-semibold ${factor.points > 0 ? "text-error-text-well" : "text-success-text-well"}`}
                      >
                        {total}
                      </Text>
                    </View>
                    {factor.deductions.map((deduction, row) => (
                      <View
                        key={deduction.id}
                        testID={`trip-factor-${factor.key}-deduction-${row}`}
                        accessible
                        accessibilityLabel={`${deductionTime(deduction)}, ${deduction.title}, ${deduction.observed} · ${deduction.reason}, -${formatPoints(deduction.points)}`}
                        className="min-h-13 flex-row items-start gap-2.5 border-t-hairline border-border py-2.5"
                      >
                        <Text className="w-16 text-caption tabular-nums text-text-secondary">
                          {deductionTime(deduction)}
                        </Text>
                        <View className="min-w-0 flex-1">
                          <Text className="text-body font-semibold text-text">
                            {deduction.title}
                          </Text>
                          <Text className="mt-0.5 text-caption text-text-secondary">
                            {deduction.observed} · {deduction.reason}
                          </Text>
                        </View>
                        <Text className="text-body font-semibold tabular-nums text-error-text-well">
                          -{formatPoints(deduction.points)}
                        </Text>
                      </View>
                    ))}
                  </View>
                </ExpandableRow>
              );
            })}
          </View>
          <SectionHeading
            testID="trip-habits-heading"
            title="Driving habits"
            subtitle="Good and dangerous patterns observed on this trip"
            className="mt-7 mb-3"
          />
          <TripHabits habits={score.habits} />
          <SectionHeading
            testID="trip-coaching-heading"
            title="Personalized coaching"
            className="mt-7 mb-2.5"
          />
          {score.coaching.map((tip, index) => (
            <View
              key={tip.id}
              testID={`trip-coaching-${index}`}
              accessible
              accessibilityLabel={`${tip.title}. ${tip.body}`}
              className={`flex-row gap-3.5 border-border py-3.5 ${index > 0 ? "border-t-hairline" : ""}`}
            >
              <View className="size-10 items-center justify-center rounded-full bg-card shadow-raised">
                <Icon name={tip.icon} className={`text-icon-sm ${toneClasses[tip.tone]}`} />
              </View>
              <View className="min-w-0 flex-1">
                <Text className="text-row font-semibold text-text">{tip.title}</Text>
                <Text className="mt-0.5 text-body text-text-secondary">{tip.body}</Text>
              </View>
            </View>
          ))}
          <SectionHeading testID="trip-stats-heading" title="Trip stats" className="mt-7 mb-2.5" />
          <StatGrid testID="trip-stats" stats={tripStats(score.metrics)} />
          <Text testID="trip-stats-footnote" className="mt-2.5 text-caption text-text-secondary">
            Speeding time covered {formatPercent(score.metrics.speedingPercent)} of scored speed
            samples.
          </Text>
        </>
      ) : null}
    </ScrollView>
  );
}
