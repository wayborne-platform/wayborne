import { router } from "expo-router";
import { z } from "zod";
import { readDeviceSetting, writeDeviceSetting } from "@/features/drive";
import { create } from "zustand";
import {
  type CarSetup,
  type FirstRun,
  type LaunchDestination,
  launchDestination,
  setupSteps,
} from "./firstRun";

/** The setting row holding the terms version accepted in onboarding (legacy wayborne:legal-accepted:v1). */
const acceptedTermsKey = "accepted-terms";
/** The setting row holding the first-run car setup as JSON (legacy carSetup.v1). */
const carSetupKey = "car-setup";

/** The terms version onboarding records (legacy LEGAL_ACCEPTANCE_VALUE). */
const termsVersion = "terms-privacy-v1";

/** A stored terms version: any non-empty text. */
const storedTerms = z.string().min(1);

/** A stored car setup row. */
const storedCarSetup = z.discriminatedUnion("status", [
  z.object({ status: z.enum(["active", "deferred"]), step: z.enum(setupSteps) }),
  z.object({ status: z.literal("complete") }),
]);

/** The one first-run store, empty until `loadFirstRun` fills it. Only the actions below write it. */
const useFirstRunStore = create<FirstRun>(() => ({ acceptedTerms: null, carSetup: null }));

/** A row's text, or null when it was never set or could not be read (warned about). */
function readRow(key: string) {
  const stored = readDeviceSetting(key);
  if (stored.ok) return stored.value;
  console.warn(`Could not read ${key}:`, stored.message);
  return null;
}

/** A stored car setup, or null when there is none or it does not parse, which is "not set up". */
function parseCarSetup(text: string | null): CarSetup | null {
  if (text === null) return null;
  try {
    const parsed = storedCarSetup.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Reads what is stored about first run into the store. Synchronous, so the root layout calls it
 * once at module load, before anything renders, and the launch gate never shows the tabs first.
 */
export function loadFirstRun() {
  const terms = storedTerms.safeParse(readRow(acceptedTermsKey));
  useFirstRunStore.setState({
    acceptedTerms: terms.success ? terms.data : null,
    carSetup: parseCarSetup(readRow(carSetupKey)),
  });
}

/** Where the app lands now, for the root layout's gate. It follows every change to first run. */
export function useLaunchDestination(): LaunchDestination {
  return launchDestination(useFirstRunStore());
}

/** Stores the first-run car setup and puts it in the store; on a failed write the store keeps the old one. */
export function saveCarSetup(setup: CarSetup) {
  const stored = writeDeviceSetting(carSetupKey, JSON.stringify(setup));
  if (!stored.ok) throw new Error(stored.message);
  useFirstRunStore.setState({ carSetup: setup });
}

/**
 * Finishes onboarding: records the accepted terms and opens the first-run car setup at Connect
 * (legacy App.tsx handleContinue). The gate then moves on to the wizard. Analytics consent, which
 * the legacy app turned on here, has no counterpart: this app collects no analytics.
 */
export function completeOnboarding() {
  const stored = writeDeviceSetting(acceptedTermsKey, termsVersion);
  if (!stored.ok) throw new Error(stored.message);
  useFirstRunStore.setState({ acceptedTerms: termsVersion });
  saveCarSetup({ status: "active", step: "Connect" });
}

/** Finishes the first-run car setup, so later launches land on the tabs. */
export function completeCarSetup() {
  saveCarSetup({ status: "complete" });
}

/**
 * Opens the car setup wizard over the tabs from its first step, as a rerun that stores nothing
 * (legacy App.tsx onSetupCar). Home's buttons and the trouble codes sheet call it.
 */
export function openCarSetup() {
  router.push("/car-setup");
}
