import { AppRegistry } from "react-native";
import { z } from "zod";
import { isAdapterId } from "../features/adapter/central";
import { createBleCentral } from "../features/adapter/bleCentral";

/*
 * Spike: the headless task DriveService runs after a companion presence wake. It proves life,
 * proves timers fire, then connects to the adapter through the app's real central and reads one
 * ELM327 reply. Every line is prefixed for `adb logcat -s ReactNativeJS:* WaycanWake:*`.
 */

const holdMs = 30_000;
const replyTimeoutMs = 8_000;

const wakeData = z.object({
  address: z.string().nullish(),
  reason: z.string().nullish(),
  callbackAtMs: z.number().nullish(),
});

const log = (text: string) => console.log(`[WaycanWake] wall=${Date.now()} ${text}`);
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** True while a task runs, so a second "appeared" does not open a second link. */
let running = false;

async function wake(raw: unknown) {
  const startedAt = Date.now();
  const data = wakeData.parse(raw);
  const sinceCallback = data.callbackAtMs ? startedAt - data.callbackAtMs : null;
  log(`js-start reason=${data.reason} address=${data.address} callbackToJsMs=${sinceCallback}`);
  if (running) {
    log("already running, ignored");
    return;
  }
  running = true;
  let ticks = 0;
  const ticker = setInterval(() => {
    ticks += 1;
    if (ticks % 5 === 0) log(`timer tick ${ticks}`);
  }, 1_000);
  try {
    if (!data.address || !isAdapterId(data.address)) {
      log("no address, nothing to connect");
      return;
    }
    const central = createBleCentral();
    log(`bluetooth access=${(await central.readAccess()).status}`);
    const transport = central.transport({ id: data.address, name: "WayCAN" });
    let reply = "";
    let replied: () => void = () => {};
    const gotReply = new Promise<void>((resolve) => {
      replied = resolve;
    });
    const connectAt = Date.now();
    const result = await transport.connect({
      onData(bytes) {
        reply += String.fromCharCode(...bytes);
        if (reply.includes(">")) replied();
      },
      onLost: () => log("link lost"),
    });
    log(`connect=${result} connectMs=${Date.now() - connectAt} sinceJsStartMs=${Date.now() - startedAt}`);
    if (result !== "connected") return;
    const askedAt = Date.now();
    transport.write(Uint8Array.from("ATI\r", (char) => char.charCodeAt(0)));
    await Promise.race([gotReply, sleep(replyTimeoutMs)]);
    log(`reply=${JSON.stringify(reply)} replyMs=${Date.now() - askedAt}`);
    // Hold the link and the process to show the foreground service keeps both.
    await sleep(holdMs);
    transport.disconnect();
  } catch (error) {
    log(`error ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    clearInterval(ticker);
    running = false;
    log(`js-done ticks=${ticks} totalMs=${Date.now() - startedAt}`);
  }
}

AppRegistry.registerHeadlessTask("WaycanWake", () => wake);
