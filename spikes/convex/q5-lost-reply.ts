// Q5. A lost reply. Run: pnpm q5 (backend running)
//
// 1. A "phone" process writes its outbox record ("not confirmed") to a file standing in for the
//    trip row in SQLite, then sends the upload over the WebSocket client (ConvexClient, what the
//    app would use) through a TCP proxy.
// 2. The proxy forwards everything to the server, but once the upload's bytes have gone up it
//    drops every byte coming back. The server commits; the phone never hears.
// 3. This script waits until the trip is on the server, then kills the phone process (SIGKILL).
// 4. A fresh phone process reads the outbox, sees "not confirmed", sends the same upload
//    directly, and records the answer.
// 5. End state: one trip, one file, and the retry's answer is the answer the first send earned.
//
// Usage inside: node ... q5-lost-reply.ts phone <proxyUrl> <outboxFile>
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { ConvexClient } from "convex/browser";
import { generatedTrip } from "./lib/drives.ts";
import { api, check, client, convexUrl, finish, newTripId, newUserId, uploadOf } from "./lib/client.ts";

type Outbox = { userId: string; tripId: string; endedAt: number; status: "not confirmed" | "confirmed"; answer?: unknown };

/** The phone: send (or resend) the outbox's upload, record the answer. */
async function phone(url: string, outboxFile: string) {
  const outbox = JSON.parse(readFileSync(outboxFile, "utf8")) as Outbox;
  if (outbox.status === "confirmed") return console.log("phone: nothing to send");
  // The upload is rebuilt from the stored trip, so it is byte-identical to the first send.
  const upload = uploadOf(generatedTrip(0.5, 55), outbox.endedAt);
  const convex = new ConvexClient(url);
  console.log(`phone ${process.pid}: sending ${outbox.tripId} via ${url}`);
  const { answer } = await convex.mutation(api.trips.upload, { userId: outbox.userId, tripId: outbox.tripId, ...upload });
  writeFileSync(outboxFile, JSON.stringify({ ...outbox, status: "confirmed", answer }));
  console.log(`phone ${process.pid}: confirmed ${JSON.stringify(answer)}`);
  await convex.close();
}

/** A TCP proxy that drops everything from the server once `upBytes` have gone up. */
function lossyProxy(target: URL, upBytes: number) {
  const server = net.createServer((down) => {
    const up = net.connect(Number(target.port), target.hostname);
    let sent = 0;
    let dropping = false;
    down.on("data", (chunk) => {
      sent += chunk.length;
      up.write(chunk);
      if (sent >= upBytes && !dropping) {
        dropping = true;
        console.log(`proxy: ${sent} bytes went up; dropping every reply from now on`);
      }
    });
    up.on("data", (chunk) => {
      if (!dropping) down.write(chunk);
    });
    up.on("error", () => down.destroy());
    down.on("error", () => up.destroy());
    up.on("close", () => down.destroy());
    down.on("close", () => up.destroy());
  });
  return new Promise<{ url: string; close: () => void }>((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      const port = (server.address() as net.AddressInfo).port;
      resolve({ url: `http://127.0.0.1:${port}`, close: () => server.close() });
    }),
  );
}

function runPhone(url: string, outboxFile: string) {
  const child = spawn(
    process.execPath,
    ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "--import", "./lib/register.mjs", "q5-lost-reply.ts", "phone", url, outboxFile],
    { cwd: import.meta.dirname, stdio: ["ignore", "inherit", "inherit"] },
  );
  return child;
}

if (process.argv[2] === "phone") {
  await phone(process.argv[3]!, process.argv[4]!);
  process.exit(0);
}

const convex = client();
const userId = newUserId("q5");
const tripId = newTripId();
const endedAt = Date.now();
const outboxFile = path.join(import.meta.dirname, "out", `q5-outbox-${tripId}.json`);
rmSync(path.dirname(outboxFile), { recursive: true, force: true });
(await import("node:fs")).mkdirSync(path.dirname(outboxFile), { recursive: true });
// The phone binds the trip to its owner and marks it unconfirmed before any network call.
writeFileSync(outboxFile, JSON.stringify({ userId, tripId, endedAt, status: "not confirmed" } satisfies Outbox));
const upload = uploadOf(generatedTrip(0.5, 55), endedAt);
const filesBefore = (await convex.query(api.trips.counts, { userId })).files;

// The WebSocket handshake and query-set messages are small; the upload is tens of KB of base64.
const proxy = await lossyProxy(new URL(convexUrl), upload.file.byteLength);
const first = runPhone(proxy.url, outboxFile);
let committed = null;
for (let i = 0; i < 100 && committed === null; i += 1) {
  await new Promise((r) => setTimeout(r, 200));
  committed = await convex.query(api.trips.get, { userId, tripId });
}
check("the server committed the first send", committed !== null);
first.kill("SIGKILL");
await new Promise((r) => first.once("exit", r));
proxy.close();
const outboxAfterKill = JSON.parse(readFileSync(outboxFile, "utf8")) as Outbox;
check("the killed phone never heard back: outbox still not confirmed", outboxAfterKill.status === "not confirmed");

const second = runPhone(convexUrl, outboxFile);
await new Promise((r) => second.once("exit", r));
const outbox = JSON.parse(readFileSync(outboxFile, "utf8")) as Outbox;
const after = await convex.query(api.trips.counts, { userId });
const expected = {
  routeExpiresAt: endedAt + 90 * 86_400_000,
  status: "stored",
  tripId,
  uploadHash: createHash("sha256").update(new Uint8Array(upload.file)).digest("hex"),
};
check("the retry is confirmed", outbox.status === "confirmed");
check("end state: one trip", after.trips === 1, `${after.trips} trip(s)`);
check("end state: one new file", after.files === filesBefore + 1, `${filesBefore} -> ${after.files}`);
check("the retry got the answer the first send earned", JSON.stringify(outbox.answer) === JSON.stringify(expected), JSON.stringify(outbox.answer));
const row = await convex.query(api.trips.get, { userId, tripId });
check("the row was not rewritten by the retry", row?.changedAt === committed?.changedAt, `${committed?.changedAt}`);
if (existsSync(outboxFile)) rmSync(outboxFile);
finish();
process.exit(0);
