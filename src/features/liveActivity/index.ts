// The iOS Live Activity for a trip in progress: its one owner, which follows the recorder, and
// the platform host seam it acts through. Android's host does nothing.
export { type ActivityHost, replaceActivityHost, type TripActivityProps } from "./host";
export { startLiveActivity } from "./owner";
