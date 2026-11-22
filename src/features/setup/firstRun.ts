/*
 * First run as pure decisions: what is stored about it, where a launch lands, and where an
 * unfinished car setup resumes. State in, destination out; the store reads and writes the rows.
 */

/** The five car setup steps in order, with the names the progress bar reads (legacy SETUP_STEPS). */
export const setupSteps = ["Connect", "Pair", "Scan", "Permissions", "Configure"] as const;

/** One car setup step. */
export type SetupStep = (typeof setupSteps)[number];

/**
 * The first-run car setup as stored (legacy carSetup.v1 CarSetupProgress): open at a step,
 * left at a step with "Set up later", or finished.
 */
export type CarSetup =
  | { status: "active"; step: SetupStep }
  | { status: "deferred"; step: SetupStep }
  | { status: "complete" };

/**
 * Everything stored about first run. `acceptedTerms` is the terms version the driver accepted in
 * onboarding, null before onboarding finished. `carSetup` is null when none was ever stored.
 */
export type FirstRun = { acceptedTerms: string | null; carSetup: CarSetup | null };

/** What a launch shows: onboarding, the car setup wizard resuming at a step, or the tabs. */
export type LaunchDestination =
  | { screen: "onboarding" }
  | { screen: "car-setup"; step: SetupStep }
  | { screen: "tabs" };

/**
 * Where an unfinished setup resumes after a restart: Pair once it had passed Connect, never
 * later, because a pairing and a sensor scan do not survive a restart. Connect otherwise
 * (legacy utils/carSetup.ts resumeSetupStep).
 */
function resumeStep(setup: CarSetup | null): SetupStep {
  return setup !== null && setup.status !== "complete" && setup.step !== "Connect"
    ? "Pair"
    : "Connect";
}

/**
 * Where a launch lands, in the legacy order (App.tsx and utils/carSetup.ts shouldLaunchCarSetup):
 * onboarding until the terms were accepted, then the wizard while the first-run setup is open,
 * otherwise the tabs. A deferred, finished or missing setup lands on the tabs.
 */
export function launchDestination({ acceptedTerms, carSetup }: FirstRun): LaunchDestination {
  if (acceptedTerms === null) return { screen: "onboarding" };
  if (carSetup?.status === "active") return { screen: "car-setup", step: resumeStep(carSetup) };
  return { screen: "tabs" };
}
