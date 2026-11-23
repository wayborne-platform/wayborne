import { router } from "expo-router";
import { useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { useCSSVariable } from "uniwind";
import {
  type AdapterState,
  connectAdapter,
  describeError,
  foundAdapters,
  type ListedAdapter,
  problemMessage,
  scanSensorSupport,
  searchForAdapters,
  useAdapter,
} from "@/features/adapter";
import { useBackgroundRecording } from "@/features/drive";
import {
  openLocationSettings,
  requestLocationPermission,
  useLocationPermission,
} from "@/features/location";
import { readMotionPermission, requestMotionPermission } from "@/features/phone";
import { toSpeedingThreshold } from "@/features/score";
import {
  setSpeedingThreshold,
  turnOffBackgroundRecording,
  turnOnBackgroundRecording,
  useSettings,
} from "@/features/settings";
import type { ClockTime } from "@/lib/clock";
import { useResolved } from "@/lib/useResolved";
import { type SetupStep, setupSteps } from "./firstRun";
import { type HeroStep, SetupHero } from "./SetupHero";
import { completeCarSetup, saveCarSetup, useLaunchDestination } from "./store";
import { ChoiceTile, Strong, Tip, WizardButton, WizardCard } from "./wizardKit";

/** Each step's title and description (legacy CarSetupWizard.tsx TITLES and DESCRIPTIONS). */
const stepCopy = {
  Connect: {
    title: "Plug in your WayCAN",
    description: "Ignition off. Push it into the OBD-II port until it seats.",
  },
  Pair: {
    title: "Pair over Bluetooth",
    description: "Ignition on, stay parked. Pair here, not in phone settings. No PIN.",
  },
  Scan: {
    title: "Scan car sensors",
    description:
      "Checks which readings your car reports. Keep the ignition on. Nothing is changed on the car.",
  },
  Permissions: {
    title: "Choose permissions",
    description:
      "Choose what Wayborne can access. Each button opens the relevant phone permission. You can change these later.",
  },
  Configure: {
    title: "Configure your trips",
    description:
      "Choose how trips are recorded and when speeding affects your score. You can adjust these in Settings.",
  },
} as const satisfies Record<SetupStep, { title: string; description: string }>;

/** Each step's primary button (legacy CarSetupWizard.tsx footer). */
const nextLabels = {
  Connect: "It's plugged in",
  Pair: "Continue",
  Scan: "Continue",
  Permissions: "Continue with these choices",
  Configure: "Finish setup",
} as const satisfies Record<SetupStep, string>;

/** The speeding tolerances offered, in mph over the posted limit (legacy [0, 5, 10]). */
const tolerances = [0, 5, 10].flatMap((mph) => toSpeedingThreshold(mph) ?? []);

/** The legacy default when a step's action failed without a message. */
const defaultError = "This step did not finish. Try again.";

/**
 * The sensor scan in this run of the wizard. `found` belongs to the session that was live when it
 * ran (`since`), so a reconnect makes it stale; `failed` is a tried scan with no result; `skipped`
 * is "Continue without scanning" (legacy scan, scanAttempted and scanSkipped).
 */
type ScanState =
  | { status: "none" }
  | { status: "found"; since: ClockTime; count: number; speed: boolean; rpm: boolean }
  | { status: "failed" }
  | { status: "skipped" };

/** The step after or before `step`, or null past either end. */
function stepBeside(step: SetupStep, by: 1 | -1): SetupStep | null {
  return setupSteps[setupSteps.indexOf(step) + by] ?? null;
}

/** Whether the step has the hero art. */
function isHeroStep(step: SetupStep): step is HeroStep {
  return step === "Connect" || step === "Pair" || step === "Scan";
}

/** The live session's start, which tells one connection from the next, or null when none is live. */
function liveSince(state: AdapterState) {
  return state.status === "ready" ? state.since : null;
}

/**
 * Leaves the wizard. A rerun goes back to the screen under it. First run leaves for the tabs with
 * nothing under them, since a link to a guarded route can stack another wizard below this one.
 */
function close(firstRun: boolean) {
  if (!firstRun && router.canGoBack()) return router.back();
  if (router.canDismiss()) router.dismissAll();
  router.replace("/");
}

/**
 * The car setup wizard (legacy components/CarSetupWizard.tsx with its host CarSetup.tsx), full
 * screen over everything: "Set up car" with "Set up later", the five-bar progress, and per step
 * the hero (first three steps), "Step n of 5", title and description, the step's content, the busy
 * line and the error line, then "Back" and the step's primary button. Connect explains plugging
 * in; Pair searches for and connects the WayCAN through the adapter session; Scan runs the sensor
 * support scan; Permissions asks for location and, on iOS, motion; Configure sets background
 * recording through its turn-on flow and the speeding tolerance, and "Finish setup" closes it.
 * Opened by the launch gate on first run, it stores its step as it goes and resumes by the legacy
 * rule; opened over the tabs, it is a rerun from Connect that stores nothing. Rendered by
 * `app/car-setup.tsx`; parts have testIDs under `car-setup`.
 */
export function CarSetupWizard() {
  const destination = useLaunchDestination();
  const [firstRun] = useState(() => destination.screen === "car-setup");
  const [step, setStep] = useState<SetupStep>(() =>
    destination.screen === "car-setup" ? destination.step : "Connect",
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scan, setScan] = useState<ScanState>({ status: "none" });
  const locked = useRef(false);
  const adapter = useAdapter((view) => view.state);
  const discovering = useAdapter((view) => view.discovery.status === "scanning");
  const since = liveSince(adapter);
  const connected = since !== null;
  const validScan = scan.status === "found" && scan.since === since;
  const primary = useCSSVariable("--color-primary");

  /** Runs one action of a step with its busy label, one at a time; a failure becomes the error line. */
  const run = async (label: string, action: () => void | Promise<void>) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(label);
    setError(null);
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error && failure.message !== "" ? failure.message : defaultError);
    } finally {
      locked.current = false;
      setBusy(null);
    }
  };

  /**
   * Moves to `next`, storing it on first run (legacy move): Pair and before forget the scan. The
   * scroll view is keyed by step, so each step opens at its top.
   */
  const move = (next: SetupStep, withoutScan = false) =>
    void run("Saving", () => {
      if (firstRun) saveCarSetup({ status: "active", step: next });
      const index = setupSteps.indexOf(next);
      if (withoutScan) setScan({ status: "skipped" });
      else if (index <= setupSteps.indexOf("Pair")) setScan({ status: "none" });
      else if (next === "Scan" && scan.status === "skipped") setScan({ status: "none" });
      setStep(next);
    });

  const later = () =>
    void run("Saving", () => {
      if (firstRun) saveCarSetup({ status: "deferred", step });
      close(firstRun);
    });

  const finish = () =>
    void run("Saving setup", () => {
      if (firstRun) completeCarSetup();
      close(firstRun);
    });

  const next = stepBeside(step, 1);
  const previous = stepBeside(step, -1);
  const nextDisabled =
    busy !== null ||
    discovering ||
    (step === "Pair" && !connected) ||
    (step === "Scan" && !validScan);
  const index = setupSteps.indexOf(step);

  return (
    <View testID="car-setup" className="flex-1 bg-background pt-safe">
      <View className="w-full max-w-140 flex-1 self-center">
        <View className="flex-row items-center justify-between px-5 pt-4">
          <Text accessibilityRole="header" className="text-sheet-title text-text">
            Set up car
          </Text>
          <Pressable
            testID="car-setup-later"
            accessibilityRole="button"
            accessibilityState={{ disabled: busy !== null || discovering }}
            disabled={busy !== null || discovering}
            onPress={later}
            className="py-3.5"
          >
            <Text className="text-detail text-text-secondary">Set up later</Text>
          </Pressable>
        </View>
        <View
          testID="car-setup-progress"
          accessible
          accessibilityLabel={`Step ${index + 1} of ${setupSteps.length}: ${step}`}
          className="flex-row gap-1.5 px-5 pt-3 pb-4"
        >
          {setupSteps.map((name, at) => (
            <View
              key={name}
              className={`h-0.75 flex-1 rounded-track ${at <= index ? "bg-primary" : "bg-surface-elevated"}`}
            />
          ))}
        </View>
        <ScrollView
          key={step}
          contentContainerClassName="gap-3.5 px-5 pb-6"
          showsVerticalScrollIndicator={false}
        >
          {isHeroStep(step) ? <SetupHero step={step} /> : null}
          <Text
            testID="car-setup-eyebrow"
            className="mt-1 text-small font-semibold tracking-eyebrow text-text-secondary uppercase"
          >
            {`Step ${index + 1} of ${setupSteps.length}`}
          </Text>
          <Text
            testID="car-setup-title"
            accessibilityRole="header"
            className="text-step-title text-text"
          >
            {stepCopy[step].title}
          </Text>
          <Text testID="car-setup-description" className="text-message text-text-secondary">
            {stepCopy[step].description}
          </Text>
          {step === "Connect" ? <ConnectStep /> : null}
          {step === "Pair" ? (
            <PairStep adapter={adapter} busy={busy !== null} discovering={discovering} run={run} />
          ) : null}
          {step === "Scan" ? (
            <ScanStep
              scan={scan}
              valid={validScan}
              connected={connected}
              busy={busy !== null}
              onScan={() =>
                void run("Scanning sensors", async () => {
                  setScan({ status: "none" });
                  if (since === null) {
                    setScan({ status: "failed" });
                    throw new Error("Reconnect your connector before scanning.");
                  }
                  const result = await scanSensorSupport();
                  if (!result.ok) {
                    setScan({ status: "failed" });
                    throw new Error(
                      result.failure.reason === "not-connected"
                        ? "Reconnect your connector before scanning."
                        : describeError(result.failure.error),
                    );
                  }
                  if (result.sensors.count === 0) {
                    setScan({ status: "failed" });
                    throw new Error(
                      "No sensors reported. Check the ignition and connector, then try again.",
                    );
                  }
                  setScan({ status: "found", since, ...result.sensors });
                })
              }
              onSkip={() => move("Permissions", true)}
            />
          ) : null}
          {scan.status === "skipped" && (step === "Permissions" || step === "Configure") ? (
            <WizardCard
              testID="car-setup-unconfirmed"
              title="Sensor readings unconfirmed"
              detail="The sensor scan was skipped. Speed, RPM, and other OBD readings are unconfirmed. Retry from Home's Set up car. GPS features depend on location access."
            />
          ) : null}
          {step === "Permissions" ? <PermissionsStep busy={busy !== null} run={run} /> : null}
          {step === "Configure" ? (
            <ConfigureStep connected={connected} busy={busy !== null} run={run} />
          ) : null}
          {busy === null ? null : (
            <View
              testID="car-setup-busy"
              accessibilityLiveRegion="polite"
              className="flex-row items-center gap-2.5"
            >
              <ActivityIndicator color={typeof primary === "string" ? primary : undefined} />
              <Text className="text-subtitle text-text-secondary">{busy}…</Text>
            </View>
          )}
          {error === null ? null : (
            <Text
              testID="car-setup-error"
              accessibilityRole="alert"
              className="text-alert text-error-text"
            >
              {error}
            </Text>
          )}
        </ScrollView>
        <View className="flex-row items-center gap-3 border-t border-border px-5 pt-5 pb-safe-offset-5">
          {previous === null ? null : (
            <Pressable
              testID="car-setup-back"
              accessibilityRole="button"
              accessibilityState={{ disabled: busy !== null || discovering }}
              disabled={busy !== null || discovering}
              onPress={() => move(previous)}
              className="p-3.5"
            >
              <Text className="text-subtitle text-text">Back</Text>
            </Pressable>
          )}
          <View className="flex-1">
            <WizardButton
              testID="car-setup-next"
              label={nextLabels[step]}
              look="primary"
              disabled={nextDisabled}
              onPress={() => (next === null ? finish() : move(next))}
            />
          </View>
        </View>
      </View>
    </View>
  );
}

/** What each step body gets to run its actions through the wizard's busy and error lines. */
type Run = (label: string, action: () => void | Promise<void>) => Promise<void>;

/** Connect: where the port is, and which WayCAN modes it needs. */
function ConnectStep() {
  return (
    <>
      <Tip testID="car-setup-tip-port" glyph="port">
        <Strong>Under the dash</Strong>, left of the steering column near your knees. Your manual
        lists the exact spot.
      </Tip>
      <Tip testID="car-setup-tip-power" glyph="power">
        Use a WayCAN with <Strong>BLE on</Strong> and <Strong>ELM327 mode</Strong> selected.
      </Tip>
    </>
  );
}

/**
 * Pair: the platform's Bluetooth tip, a row per adapter the search heard with "Pair" (or
 * "Connected" for the live one), "Find my WayCAN" that becomes "Search again", the nothing-found
 * card after an empty search, and what stopped the search or a connect. The search and connect
 * are the adapter session's, as the Live tab's pairing sheet uses them.
 */
function PairStep({
  adapter,
  busy,
  discovering,
  run,
}: {
  adapter: AdapterState;
  busy: boolean;
  discovering: boolean;
  run: Run;
}) {
  const discovery = useAdapter((view) => view.discovery);
  const saved = useAdapter((view) => view.saved);
  const [searched, setSearched] = useState(false);
  const adapters = foundAdapters(discovery);
  const searchProblem =
    discovery.status === "blocked"
      ? problemMessage(discovery.problem)
      : discovery.status === "stopped"
        ? discovery.failure
        : null;
  const isLive = (found: ListedAdapter) => adapter.status === "ready" && saved?.id === found.id;

  const pair = (found: ListedAdapter) =>
    void run("Pairing", async () => {
      const outcome = await connectAdapter(found);
      if (!outcome.ok && outcome.problem !== null) throw new Error(problemMessage(outcome.problem));
    });

  return (
    <>
      <Tip testID="car-setup-tip-bluetooth" glyph="bluetooth">
        {Platform.OS === "android"
          ? "Allow Nearby devices when asked. Older Android versions also need Location to find Bluetooth devices."
          : "Allow Bluetooth when asked so Wayborne can find the WayCAN in this car."}
      </Tip>
      {adapters.map((found, at) => (
        <View
          key={found.id}
          testID={`car-setup-device-${at}`}
          className="flex-row items-center gap-3 border-b border-border py-3"
        >
          <View className="flex-1">
            <Text
              testID={`car-setup-device-${at}-name`}
              className="text-subtitle font-semibold text-text"
            >
              {found.label}
            </Text>
            <Text className="text-detail text-text-secondary">{found.id}</Text>
          </View>
          <WizardButton
            testID={`car-setup-device-${at}-pair`}
            label={isLive(found) ? "Connected" : "Pair"}
            look="secondary"
            disabled={busy || isLive(found)}
            onPress={() => pair(found)}
          />
        </View>
      ))}
      <WizardButton
        testID="car-setup-find"
        label={
          discovering ? "Looking for your WayCAN…" : searched ? "Search again" : "Find my WayCAN"
        }
        look="secondary"
        disabled={busy || discovering}
        onPress={() =>
          void run("Searching", async () => {
            setSearched(true);
            await searchForAdapters();
          })
        }
      />
      {searched && !discovering && adapters.length === 0 ? (
        <WizardCard
          testID="car-setup-nothing-found"
          title="No WayCAN found?"
          detail="Check that it has power, Bluetooth is on, and no other app is connected. Confirm BLE and ELM327 mode in the WayCAN settings, then search again."
        />
      ) : null}
      {searchProblem === null ? null : (
        <Text
          testID="car-setup-pair-problem"
          accessibilityRole="alert"
          className="text-alert text-error-text"
        >
          {searchProblem}
        </Text>
      )}
    </>
  );
}

/**
 * Scan: the result card after a scan this connection ran (or the explanation before one), the
 * reconnect card while disconnected, "Scan car sensors" or "Scan again", and after a failed or
 * stale attempt the card and button to continue without scanning.
 */
function ScanStep({
  scan,
  valid,
  connected,
  busy,
  onScan,
  onSkip,
}: {
  scan: ScanState;
  valid: boolean;
  connected: boolean;
  busy: boolean;
  onScan: () => void;
  onSkip: () => void;
}) {
  const reported = (supported: boolean) => (supported ? "available" : "not reported");
  return (
    <>
      {valid && scan.status === "found" ? (
        <WizardCard
          testID="car-setup-scan-result"
          title={`${scan.count} supported sensors found`}
          detail={`Speed ${reported(scan.speed)} · RPM ${reported(scan.rpm)}. Available readings vary by vehicle.`}
        />
      ) : (
        <WizardCard
          testID="car-setup-scan-about"
          title="One scan for this car"
          detail="This checks sensor support. It does not change your car's settings. Scan again when you move the connector to another car."
        />
      )}
      {connected ? null : (
        <WizardCard
          testID="car-setup-reconnect"
          title="Reconnect your connector"
          detail="Go back to Pair to reconnect before scanning."
        />
      )}
      <WizardButton
        testID="car-setup-scan"
        label={valid ? "Scan again" : "Scan car sensors"}
        look="secondary"
        disabled={busy || !connected}
        onPress={onScan}
      />
      {!valid && (scan.status !== "none" || !connected) ? (
        <>
          <WizardCard
            testID="car-setup-skip-card"
            title="You can finish setup without this scan"
            detail="Speed, RPM, and other OBD readings are unconfirmed. You can scan again from Home's Set up car when the connector and ignition are ready."
          />
          <WizardButton
            testID="car-setup-skip-scan"
            label="Continue without scanning"
            look="secondary"
            disabled={busy}
            onPress={onSkip}
          />
        </>
      ) : null}
    </>
  );
}

/**
 * Permissions: a card per permission this app uses, each with its request button, which reads
 * "Allowed" once granted; then the legacy note and "Open phone Settings". Location is the location
 * feature's. Motion & fitness asks iOS for its permission; on Android the motion sensor needs none,
 * so it reads "Allowed". The legacy Notifications card is left out: this app sends no notification
 * when a drive starts, and the background service's notification is asked for by background
 * recording in Configure.
 */
function PermissionsStep({ busy, run }: { busy: boolean; run: Run }) {
  const location = useLocationPermission();
  const motionOnOpen = useResolved(readMotionPermission);
  const [motionAnswer, setMotionAnswer] = useState<boolean | null>(null);
  const motion = motionAnswer ?? motionOnOpen ?? false;
  const refused = (title: string) =>
    new Error(
      `${title} is not allowed. You can continue with limited features or change access in phone Settings.`,
    );
  return (
    <>
      <WizardCard
        testID="car-setup-location"
        title="Location"
        detail="Routes, street names, and GPS trip data while the app is open."
      >
        <WizardButton
          testID="car-setup-location-allow"
          label={location?.status === "granted" ? "Allowed" : "Allow location"}
          look="secondary"
          disabled={busy || location?.status === "granted"}
          onPress={() =>
            void run("Requesting location", async () => {
              if ((await requestLocationPermission()).status !== "granted")
                throw refused("Location");
            })
          }
        />
      </WizardCard>
      <WizardCard
        testID="car-setup-motion"
        title="Motion & fitness"
        detail="Phone movement for turning and handling insights."
      >
        <WizardButton
          testID="car-setup-motion-allow"
          label={motion ? "Allowed" : "Allow motion & fitness"}
          look="secondary"
          disabled={busy || motion}
          onPress={() =>
            void run("Requesting motion & fitness", async () => {
              const granted = await requestMotionPermission();
              setMotionAnswer(granted);
              if (!granted) throw refused("Motion & fitness");
            })
          }
        />
      </WizardCard>
      <Text className="text-detail text-text-secondary">
        Optional. Without location, routes and GPS data are unavailable. Without motion, phone
        movement insights are limited.
      </Text>
      <WizardButton
        testID="car-setup-settings"
        label="Open phone Settings"
        look="secondary"
        disabled={busy}
        onPress={() => void run("Opening settings", openLocationSettings)}
      />
    </>
  );
}

/**
 * Configure: "Trip recording" (App open or In background; the legacy copy, with its Android
 * sentence on Android only) through background recording's own turn-on and turn-off flows, so
 * choosing In background asks for its permissions in their order and a refusal is the error line; "Speeding tolerance" (0, 5 or 10 mph) through the settings'
 * threshold, which rescores trips; and whether the WayCAN is connected now.
 */
function ConfigureStep({ connected, busy, run }: { connected: boolean; busy: boolean; run: Run }) {
  const background = useBackgroundRecording((recording) => recording.enabled);
  const threshold = useSettings((settings) => settings.speedingThreshold);
  const chooseRecording = (on: boolean) => {
    if (on === background) return;
    void run("Updating recording", async () => {
      const changed = on ? await turnOnBackgroundRecording() : turnOffBackgroundRecording();
      if (!changed.ok) throw new Error(changed.message);
    });
  };
  return (
    <>
      <WizardCard
        testID="car-setup-recording"
        title="Trip recording"
        detail={`Background recording needs Always location access.${Platform.OS === "android" ? " On Android, choose Allow all the time." : ""} It uses more battery and is subject to phone background limits.`}
      >
        <View accessibilityRole="radiogroup" className="flex-row gap-2">
          {[false, true].map((on) => (
            <ChoiceTile
              key={String(on)}
              testID={on ? "car-setup-recording-background" : "car-setup-recording-app-open"}
              title={on ? "In background" : "App open"}
              note={background === on ? "Selected" : "Select"}
              checked={background === on}
              disabled={busy}
              onPress={() => chooseRecording(on)}
            />
          ))}
        </View>
      </WizardCard>
      <WizardCard
        testID="car-setup-tolerance"
        title="Speeding tolerance"
        detail="Score speeding above the posted limit plus this tolerance."
      >
        <View accessibilityRole="radiogroup" className="flex-row gap-2">
          {tolerances.map((mph) => (
            <ChoiceTile
              key={mph}
              testID={`car-setup-tolerance-${mph}`}
              title={`${mph} mph`}
              accessibilityLabel={`${mph} mph tolerance`}
              checked={threshold === mph}
              disabled={busy}
              onPress={() => void run("Saving tolerance", () => setSpeedingThreshold(mph))}
            />
          ))}
        </View>
        <Text testID="car-setup-tolerance-current" className="text-detail text-text-secondary">
          Current tolerance: {threshold} mph
        </Text>
      </WizardCard>
      <WizardCard
        testID="car-setup-connection"
        title={connected ? "You're connected" : "Connector disconnected"}
        detail={
          connected
            ? "Open Live to check vehicle readings before your first drive. Trips start when the connector connects. Keep your phone secured while driving."
            : "Setup choices are saved. Reconnect your WayCAN in Live before driving."
        }
      />
    </>
  );
}
