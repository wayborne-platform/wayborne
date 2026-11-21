import { File, Paths } from "expo-file-system";
import { Alert } from "react-native";
import { replaceFileExchange } from "@/features/sharing";

/** A file name inside the app's documents folder: letters, digits, dots, dashes, underscores. */
const fileName = /^[\w.-]+$/;

/**
 * Handles `dev/exchange?pick=<name>&share=<system|skip>`. `pick` makes the document picker answer
 * with that file from the app's documents folder (where a scenario pushes it with adb) without
 * showing the picker; `share=skip` makes sharing resolve at once without the sheet. A parameter
 * left out keeps the system's sheet. Shows the outcome in an alert titled "Exchange".
 */
export function replaceExchangeFromLink(query: URLSearchParams) {
  const pick = query.get("pick");
  const share = query.get("share") ?? "system";
  if ((pick !== null && !fileName.test(pick)) || (share !== "system" && share !== "skip")) {
    Alert.alert("Exchange", "pick must be a file name, and share system or skip.");
    return;
  }
  replaceFileExchange({
    ...(pick === null ? {} : { pick: async () => new File(Paths.document, pick).uri }),
    ...(share === "skip" ? { share: async () => {} } : {}),
  });
  Alert.alert("Exchange", `Pick ${pick ?? "with the system picker"}, share ${share}.`);
}

/** 32 random lower-case hex digits, the shape of a trip id. */
function randomId() {
  return Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
}

/**
 * Handles `dev/generate-archive?trips=<n>&minutes=<m>&name=<file>`: writes a history archive of
 * `n` made-up trips of `m` minutes each, a day apart and ending yesterday, into the app's
 * documents folder, for measuring import and export at a realistic size. Each has one sample a
 * second with a position, a posted limit and a turning force, a few speeding bursts and one hard
 * turn. The importer checks it like any file. Shows the file size in an alert titled "Generated".
 */
export async function generateArchiveFromLink(query: URLSearchParams) {
  const count = Number(query.get("trips") ?? "200");
  const minutes = Number(query.get("minutes") ?? "30");
  const name = query.get("name") ?? "generated.json";
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    !Number.isInteger(minutes) ||
    minutes < 1 ||
    !fileName.test(name)
  ) {
    Alert.alert(
      "Generated",
      "trips and minutes must be whole numbers above 0, and name a file name.",
    );
    return;
  }
  const seconds = minutes * 60;
  const yesterday = Date.now() - 86_400_000;
  const trips = Array.from({ length: count }, (_unused, index) => {
    const startedAt = yesterday - (count - index) * 86_400_000;
    const samples = Array.from({ length: seconds }, (_s, second) => {
      // Mostly at or under the limit, with a 20 s burst 14 mph over it every 10 minutes, and
      // turning forces under the unsafe threshold except one hard turn per trip: about the event
      // count of the recorded commute, not a speeding drive end to end.
      const burst = second % 600 >= 300 && second % 600 < 320;
      const kmh = burst ? 95 : Math.round(60 + 12 * Math.sin(second / 90));
      return {
        at: startedAt + second * 1000,
        speedKmh: kmh,
        rpm: 800 + kmh * 20,
        throttlePercent: Math.round(20 + 10 * Math.sin(second / 30)),
        position: {
          latitude: 42.3 + second * 0.00015,
          longitude: -71.1 + Math.sin(second / 200) * 0.01,
          fixAt: startedAt + second * 1000 - 400,
        },
        speedLimitMph: 45,
        turningForce: second === 900 ? 5 : Math.abs(Math.sin(second / 7)) * 2,
      };
    });
    const endedAt = startedAt + (seconds - 1) * 1000;
    return {
      id: randomId(),
      adapter: "Generated",
      startedAt,
      lastSampleAt: endedAt,
      endedAt,
      utcOffsetMinutes: -300,
      places: { start: "Generated Start", end: "Generated End" },
      samples,
      events: [
        { kind: "left-the-app", at: startedAt + 60_000, position: null },
        { kind: "returned-to-the-app", at: startedAt + 90_000, position: null },
      ],
    };
  });
  const archive = {
    format: "wayborne-trips",
    schemaVersion: 1,
    kind: "history",
    exportedAt: new Date().toISOString(),
    appVersion: "generated",
    trips,
  };
  const file = new File(Paths.document, name);
  await file.write(JSON.stringify(archive));
  Alert.alert("Generated", `${count} trips, ${count * seconds} samples, ${file.size} bytes.`);
}
