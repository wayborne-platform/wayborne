import { after } from "expo-widgets";
import type { ActivityHost } from "./host";
import { tripActivity } from "./TripActivity";

/** The running activity with this id, or undefined when iOS no longer shows it. */
function instance(id: string) {
  return tripActivity.getInstances().find((activity) => activity.getId() === id);
}

/**
 * The iOS host: the trip Live Activity through expo-widgets, which ActivityKit runs from the
 * widget extension its config plugin adds. A refused start (Live Activities turned off, or the app
 * not in front) and a failed update or end are logged; an activity iOS already removed is skipped.
 */
export const nativeActivityHost: ActivityHost = {
  instances: () => tripActivity.getInstances().map((activity) => activity.getId()),
  start(props, staleDate) {
    try {
      return tripActivity.start(props, undefined, staleDate ?? undefined).getId();
    } catch (error) {
      console.warn("Could not start the Live Activity:", error);
      return null;
    }
  },
  async update(id, props, staleDate) {
    try {
      await instance(id)?.update(props, staleDate ?? undefined);
    } catch (error) {
      console.warn("Could not update the Live Activity:", error);
    }
  },
  async end(id, props, dismissAt) {
    try {
      await instance(id)?.end(
        dismissAt === null ? "immediate" : after(dismissAt),
        props ?? undefined,
      );
    } catch (error) {
      console.warn("Could not end the Live Activity:", error);
    }
  },
};
