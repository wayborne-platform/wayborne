import * as TaskManager from "expo-task-manager";
import { backgroundLocationTask } from "@/features/location";
import { handleBackgroundDelivery } from "./background";

// The one import-time registration in the app: expo-task-manager requires a task to be defined at
// module scope, so a launch that starts for a delivery finds it. It only registers.
TaskManager.defineTask(backgroundLocationTask, ({ data, error }) =>
  handleBackgroundDelivery(data, error),
);
