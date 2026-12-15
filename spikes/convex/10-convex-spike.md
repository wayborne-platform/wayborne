# 10. Convex backend spike

Run on 2026-12-15 against `convex-backend-plan.html` draft 3. Code is on branch `spike-convex`, folder `spikes/convex/`. Everything ran under Node 24.22.1 on this machine against one anonymous local Convex backend (`CONVEX_AGENT_MODE=anonymous`, `convex@1.51.2`, deployment `anonymous:anonymous-agent`, no login, no cloud). Auth is out of scope: every function takes `userId` as an argument where the real design would read the session. Paths below are relative to `spikes/convex/` unless they start with `src/`. Anything I could not confirm is marked **unverified**.

## Summary

1. **The core design works.** One mutation takes the trip file as `v.bytes()`, stores it, and inserts the summary with the file id. A throw after the store removes both. Repeat-safe upload, versioned edits, deletion markers, the commit-time cursor and the 90 day expiry all behave as the plan says, each shown by a passing script.
2. **Rounding at upload breaks "scores the same".** Rounding raw GPS doubles to 6 places at upload changed a stored fact (event count, speeding events or distance) on 5 of 29 test trips, one of them an ordinary 8 hour drive. 7 places: 3 of 29. Even 9 places moves marker positions on 27 of 29. No upload-time precision is safe, because a pin pair can sit any distance from the 30, 50, 75 or 100 ft cluster limits. The fix: round positions on the phone when the fix is recorded, and keep the codec lossless. Then 29 of 29 trips score identically, full `scoreTrip` result included, at the plan's size (about 32 KB an hour).
3. **The 1 MB cap is wrong, and the real limit fails badly.** A bytes argument works up to 12,584,343 bytes over HTTP (the 16 MiB JSON body, after base64). Over the WebSocket client the limit is between 11.82 and 12.07 MiB, and an oversized mutation never errors: the server drops the socket, the client resends on every reconnect, and every other call on that client waits forever. The app's cap must sit far below that.
4. **Costs are close to the plan except the "cheap" rolling score.** Measured from the backend's own per-call usage numbers: trips only 1.3 KB per upload, simple rolling score 60 KB, one per-driver document 18 KB (the plan said 9). A 200 trip restore reads 171 KB in 2 calls. An empty "anything new?" check reads 0 bytes.
5. **The server cannot import the app's scoring code yet.** `src/features/score/events.ts:1` imports the `@/features/location` barrel, which pulls in `react-native`. Bundling `rolling.ts` into a Convex function fails on `react-native/index.js`.

## How each claim held up

| Plan claim | Result | Evidence |
| --- | --- | --- |
| A mutation stores a file and writes a document in one transaction; a throw keeps neither | Confirmed, since convex 1.48.0 (`ctx.storage.store` in mutations, `node_modules/convex/CHANGELOG.md` under 1.48.0) | `pnpm q1`: 0 to 1 file on upload; file count and row unchanged after `failAfterStore` |
| One value is capped at 1 MB, about 29 hours | **Wrong.** Bytes argument limit is 12,584,343 bytes over HTTP, 11.82 to 12.07 MiB over WebSocket. At 32 KB an hour that is about 390 hours | `pnpm q1`; docs list function arguments at 16 MiB (`docs/production/state/limits.mdx:89`), documents at 1 MiB (`:52`), no per-value byte cap |
| An oversized upload gets an error | **Wrong over WebSocket.** No error: socket closes with 1006, client resends forever, `inflightMutations: 1` | `pnpm q1`, and a 12.5 MiB call left 25 s: 5 reconnects, never settled |
| Bytes travel as base64, a third larger | Confirmed: 31,479 byte file returned as 41,985 bytes (1.334x) | `pnpm q9` (`returnBytes`) |
| An hour is about 34 KB, 8 hours under 300 KB | Confirmed only if the phone rounds positions: 31.8 KB an hour (1 h), 31.6 (2 h), 29.3 (8 h, 236 KB). With full doubles kept: 54 KB an hour, 8 h is 404 KB | `pnpm q2` |
| Keeping every decimal costs about twice | Roughly confirmed: 1.7x (54 vs 32 KB an hour) | `pnpm q2` |
| Rounding position to about 0.1 m at upload still scores the same | **Wrong.** See summary item 2 | `pnpm q3` |
| Same upload twice writes once and answers the same | Confirmed. Second call: 0 documents written, 0 files, 921 bytes read | `pnpm q4` |
| Different file under the same id is refused | Confirmed ("conflict", nothing written) | `pnpm q4` |
| Deleted trip stays deleted when an old upload arrives | Confirmed, also when the marker came before the server ever had the trip | `pnpm q4` |
| A lost reply, then a retry from a new process, ends in one trip and the original answer | Confirmed with a real dropped connection and SIGKILL | `pnpm q5` |
| The Convex client keeps unsent calls only in memory | Confirmed. `node_modules/convex/src/browser/sync/request_manager.ts:28-43` (a `Map`), resent on reconnect by `restart()` at `:193-215`; no storage calls in `src/browser` | source read |
| An edit names its version; a stale edit is refused and overwrites nothing | Confirmed | `pnpm q6` |
| Restore pages by `ctx.db.vars.commitTs`, not `_creationTime` | Confirmed. API exists in 1.51.2 (`dist/esm-types/server/database.d.ts:310-318`), added in 1.43.0 (`CHANGELOG.md`). Two mutations committed in the opposite order to their `_creationTime`; a creation-time cursor missed one, the commit-time cursor did not | `pnpm q7` |
| The cursor needs a tie-breaker | Confirmed, and ties are common: every row one mutation writes shares one commit timestamp (the expiry job, the seed) | `pnpm q7` |
| Reading file bytes counts as file egress, not database I/O | Confirmed by the backend's log fields (`storageReadBytes` 31,479, database read 1,011 bytes for the lookup) and the docs (egress "includes ... accessing user files inside functions", `limits.mdx:202`). Billing itself **unverified** | `pnpm q9` |
| Convex file URLs work for anyone who holds them | Confirmed: no caller needed, `Cache-Control: private, max-age=2592000`, 404 after the file is deleted | `pnpm q9` |
| A trip uploaded 100 days late does not get a fresh 90 days | Confirmed: stored without a file, expiry 10 days in the past, score kept | `pnpm q10` |
| Summary under 1 KB | Confirmed: 921 bytes (`getConvexSize`, computed); restore reads 0.85 KB a row (measured) | `pnpm q8` |
| Upload I/O, trips only: about 2 KB | Confirmed: 1.31 KB written, 6 index rows. The spike reads no driver row, so add a few hundred bytes for the auth read | `pnpm q8` |
| Upload I/O, cheap rolling score: about 9 KB | **Wrong: 17.8 KB** (10.9 read, 6.9 written) with 59 trips in the window | `pnpm q8` |
| Upload I/O, simple rolling score: about 50 KB | Close: 59.9 KB (58.6 read, 1.3 written) with 59 trips in the window | `pnpm q8` |
| 1 GB of I/O covers about 4,000 drivers, trips only | **Too harsh.** Uploads plus 4 empty checks a day: 78.5 KB a month, 13,354 drivers per GiB | `pnpm q8` |
| 225 to 500 drivers with friends | Close: 210 to 428, using the plan's own guess of 12 KB of social reads per app open | `pnpm q8` numbers plus that guess |
| Function calls: about 3,300 drivers, trips only | Not measured as billing. Counting calls: 60 uploads and 120 checks a month is 180 calls, 5,555 drivers per 1M. Live query reruns not counted | arithmetic |
| File storage, 1 GB holds about 59,000 trips | Confirmed: 16.3 KB per 30 minute trip, about 65,900 trips per GiB | `pnpm q8` |
| Database storage, 0.5 GB holds about 125,000 summaries | Not tested. The local backend does not report billed storage. The spike schema has 4 indexes on `trips`, not 3; each is billed as another copy (`limits.mdx:36`) | |
| The server computes rolling score with the same pure code as the app | **Not possible today.** Bundle fails: `Unexpected "typeof"` in `react-native/index.js:27`, reached from `src/features/score/events.ts:1` | pushed a probe function, removed it |
| Upload URL path for trips over the cap | Not tested. Not needed with a cap far below 12 MiB | |
| A burst of reconnecting phones; 16 concurrent mutations | Not tested. The machine was under heavy load and the brief allowed no load test | |
| Backups, deletion marker retention, account deletion | Not tested | |

## Findings by question

### 1. One call, one transaction

`convex/trips.ts` `upload` checks the id, size, encoding, summary size (2 KB) and end time, hashes the bytes with `crypto.subtle` (works in the Convex runtime), stores the file with `ctx.storage.store`, and inserts the summary. With `failAfterStore: true` it throws after both writes; afterwards the `_storage` table and the trip index hold nothing new. I did not check whether the local backend leaves an orphan blob on disk; nothing in the API can see one.

Boundary, found by binary search with `probe.storeBytes`:

| Client | Largest that works | Smallest that fails | What the failure looks like |
| --- | --- | --- | --- |
| `ConvexHttpClient` | 12,584,343 bytes | 12,584,344 bytes | `{"code":"BadJsonBody","message":"Failed to buffer the request body: length limit exceeded"}` |
| `ConvexClient` (WebSocket) | 11.82 MiB | 12.07 MiB | No error. `WebSocket closed with code 1006`, reconnect, resend, forever |

The limit is the request size, not storage: `probe.echoLength`, which stores nothing, fails at the same size. Mutations also have their own file limits: 10 files and 16 MiB stored per mutation (`limits.mdx:182`).

### 2. The codec

`lib/codec.ts`. Version byte, then sample and event counts as varints, then a raw DEFLATE body. The counts sit outside the compressed part, so a reader can refuse a file and bound how far it inflates before it inflates. Each column is whole numbers stored as zigzag varint changes from the previous value. Nullable columns carry runs of present and absent rows first. Each numeric column starts with a mode byte: whole numbers, or raw float64 (XOR with the previous value, byte planes) when any value would not come back exactly. So the codec is lossless for whatever the phone stores.

| Field (storage.ts) | Stored as | Why nothing is lost |
| --- | --- | --- |
| `at` | ms, change from previous | Integer already |
| `speed_kmh` | change from previous | Integer byte from PID 0D |
| `rpm` | rpm x 4 | PID 0C is `(256a + b) / 4` (`src/features/adapter/obd.ts:102`) |
| `throttle_percent` | the PID 11 byte, `round(v * 255 / 100)`, decoded `byte * 100 / 255` | The app stores `byte * 100 / 255` (`obd.ts:105`), so the same division gives the same double |
| `latitude`, `longitude` | fewest decimal places from 4 to 9 that give every value back exactly, else float64 | Exact by construction; see question 3 for what rounding does |
| `fix_at` | `at - fix_at` | Integers |
| `speed_limit_mph` | change from previous | Integer, steps of 5 |
| `turning_force` | x 1000 | `toTurningForce` already rounds to 0.001 (`src/features/score/units.ts`) |
| event `kind` | one byte | Four values |
| event `turning_force`, `latitude`, `longitude` | as above | as above |

The repeated zero-speed rule needs nothing from the codec: the drives are made by running readings through the app's real `decide` (`src/features/drive/lifecycle.ts`), so the dropped zeros are already absent, and `at` keeps the gap.

Sizes, `pnpm q2` (generated drives have GPS noise of a few metres, fixes 0 to 900 ms old, tunnels of 30 to 120 s with no fix, stops of 20 to 120 s, adapter stalls, posted limits by leg, noisy turning force; they are synthetic, not recorded):

| Drive | Samples written | Old JSON, gzip | Full doubles | Phone rounds to 7 | to 6 | to 5 |
| --- | --- | --- | --- | --- | --- | --- |
| fixture, 4 min | 203 | 3.7 KB | 0.7 KB | 0.7 KB | 0.6 KB | 0.5 KB |
| 1 h | 3,349 | 116.6 KB | 54.9 KB | 35.7 KB | 32.3 KB | 27.7 KB |
| 2 h | 6,759 | 232.7 KB | 107.6 KB | 70.3 KB | 63.4 KB | 54.8 KB |
| 8 h | 26,312 | 909.0 KB | 404.4 KB | 263.5 KB | 236.4 KB | 201.5 KB |

Time and memory under Node (median of 3 to 7 runs; memory is heap plus array buffers after the step, a lower bound on the peak):

| Drive, rounded to 6 | Encode | Decode | Memory after encode | After decode (decoded rows kept) |
| --- | --- | --- | --- | --- |
| 1 h | 3.5 ms | 1.7 ms | 1.8 MB | 3.8 MB |
| 2 h | 6.2 ms | 3.0 ms | 3.1 MB | 7.5 MB |
| 8 h | 53 ms | 14 ms | 19.7 MB | 27.1 MB |

Decode memory is mostly the decoded JS row objects (about 1 KB each). A phone that streams decoded columns into SQLite would need less. I did not verify that.

Compression: I used fflate 0.8.4 (pure JS). On the same 1 h body: fflate level 9 32.3 KB, Node zlib 32.7 KB, Node brotli 11 25.5 KB. On Hermes without native code: fflate and pako are plain JS over `Uint8Array` and should run; **unverified on a device**. Node's zlib and brotli are native and not available. `CompressionStream` in Hermes: **unverified**, I found no source saying Hermes ships it. The codec avoids BigInt typed arrays so it does not depend on Hermes support for them.

### 3. A restored trip scores the same

`pnpm q3` scores each trip with the app's own `scoreTrip`, `storedFactsOf`, `tripDistance` and `speedInMph`, and compares exactly (`Object.is` on every leaf) both the `trip_score` columns and the whole `scoreTrip` result. 29 trips: the fixture, 1, 2 and 8 hour drives, 20 half-hour drives, and five drives built to sit on a threshold (pins 50 ft apart for speeding, 75 ft for braking, 30 ft for turning, 100 ft for combined markers, each within 5 mm; a route 1 mm under 0.25 mi, where distance rounds to 0.1 mi).

| Form | Trips with a stored fact changed | Trips with any change |
| --- | --- | --- |
| Lossless codec on full doubles | 0 | 0 |
| Round at upload to 5 places | 12 | 28 |
| Round at upload to 6 places | 5 (incl. the ordinary 8 h drive: speeding events 746 to 745) | 28 |
| Round at upload to 7 places | 3 | 27 |
| Round at upload to 9 places | 0 | 27 (marker positions) |
| Phone rounds to 6 when it records, codec lossless | 0 | 0 |

The question "what is the smallest precision that does not change any result" has no answer for raw doubles: a pair of pins can sit closer to a cluster limit than any rounding step. The useful question is where to round. Round on the phone at record time, before the value is stored and scored. Then the phone's score is the score of the rounded data, the server copy is bit-identical, and a restored trip scores the same by construction. Size cost against draft 3: none (31.8 KB an hour at 6 places). Trips already stored with full doubles still round-trip exactly through the float64 columns, at 54 KB an hour.

Importing the app under Node: the repo runs its scripts with Node's type stripping, but no script imports `src/`, so nothing resolved `@/`. `lib/register.mjs` adds a resolve hook for `@/` and extensionless imports. Two barrels block a plain import and are redirected to their pure module: `@/features/location` (its `index.ts` re-exports `deviceLocation.ts`, which imports `expo-location`, and `source.ts`, which imports `react-native`) to `geo.ts`; `@/features/adapter` (re-exports `session.ts` and `bleCentral.ts`) to `obd.ts`. `storage.ts` cannot be imported at all (`expo-sqlite` on line 1), and its `scoringOf` (`storage.ts:448-475`) is not exported, so `lib/score.ts` repeats that one function line for line.

### 4. Upload is safe to repeat

`pnpm q4`, all pass. Keyed on user, trip id and the SHA-256 the server computes. A repeat reads one row (921 bytes) and writes nothing. A different file answers `conflict`. A delete leaves a marker; a late upload answers `deleted`. A delete of an id the server never saw inserts a marker, and the later upload also answers `deleted`.

### 5. A lost reply

`pnpm q5`. A phone process writes its outbox ("not confirmed") to a file standing in for the SQLite row, then sends over `ConvexClient` through a TCP proxy. The proxy forwards everything up and drops everything coming back once the upload has gone up. When the trip is on the server the script SIGKILLs the phone. A new process reads the outbox and resends directly. End state: one trip, one new file, the commit timestamp unchanged by the retry, and the retry's answer equal to the answer the first send earned. The client's own resend cannot cover this: its in-flight map dies with the process, and a new process gets a new session.

### 6. Edits by version

`pnpm q6`, all pass. One gap: an edit whose reply was lost, resent, answers `stale`, because the version already moved. The phone cannot tell "my edit landed" from "someone else edited". Add an edit id (see changes).

### 7. The change cursor

`ctx.db.vars.commitTs` exists in 1.51.2 and arrived in 1.43.0. `v.commitTs()` works in the schema and in an index. `pnpm q7`:
- A second phone paged through 5 new trips, an edit, two route expiries written by one job, and a deletion marker, one change per page, and its copy matched the server.
- The two expiries share one commit timestamp. The index orders a tie by `_creationTime` (the implicit last index field), so the cursor is `(changedAt, _creationTime)` and the query reads two ranges: the rest of the tie (`eq changedAt, gt _creationTime`), then `gt changedAt`. My first version skipped tie rows in code instead; with 200 rows sharing one timestamp it re-read 100 rows per page.
- Out of order: mutation A started first and spun about 700 ms; B started 50 ms later on its own client and committed first. A phone that synced between the commits saw only B. A creation-time cursor then found nothing new; the commit-time cursor found A. Note that one `ConvexHttpClient` runs its mutations one at a time, so the race needs two clients.

A query reads one snapshot, so paging in a query needs no upper bound. `ctx.meta.getSnapshotTs()` (public since 1.47.0) matters only for paging inside a mutation.

### 8. What it costs

Numbers are the backend's own `usageStats` from its log stream (`GET /api/stream_function_logs`, the feed the dashboard reads), fields `databaseIoReadBytes` and `databaseIoWriteBytes`. They are measured, on the local backend. I did not verify that the cloud bills the same counts. `pnpm q8`:

| Per call | Read | Written | Plan |
| --- | --- | --- | --- |
| Upload, trips only | 0 KB (no driver row in the spike) | 1.31 KB, 6 index rows | about 2 KB |
| Upload, simple rolling score, 59 trips in window | 58.6 KB | 1.32 KB | about 50 KB |
| Upload, one per-driver document, 59 trips in window | 10.9 KB | 6.9 KB | about 9 KB |
| Restore of 200 trips, pages of 100 | 171 KB over 2 calls, 201 rows | 0 | not given (old app: 21 MB) |
| Empty "anything new?" | 0 bytes | 0 | small |
| Expiry job, per expired route | about 2.3 KB | about 1.2 KB | not given |
| File per 30 minute trip | | 16.3 KB file storage | |

A month for one standard driver (60 uploads, 120 empty checks): trips only 78.5 KB, simple 3.59 MB, per-driver document 1.07 MB. Per GiB of I/O: 13,354, 291 and 981 drivers before any social reads. With the plan's guess of 12 KB of social reads per app open: 210 to 428 drivers.

### 9. Reading a route back

`pnpm q9`, with a 31,479 byte file:

| Kind | Works | Counts as | Limits |
| --- | --- | --- | --- |
| Query | No. `ctx.storage` in a query has no `get` | | |
| Mutation | Yes | 1 call, 31,479 bytes `storageReadBytes`, 1 KB database read, a write transaction | 10 files, 16 MiB read per mutation; 16 MiB return (base64 adds a third) |
| Action | Yes | 2 calls (action plus an internal query for the check), 31,479 bytes `storageReadBytes` | 16 MiB return, 64 MiB memory in the Convex runtime |
| HTTP action | Yes, `Cache-Control: no-store`, refuses another caller with 404 | 2 calls (HTTP action plus internal query), 31,479 bytes `storageReadBytes`; raw bytes, no base64 | 100 MiB response (`limits.mdx:91`) |
| Raw `getUrl` | Yes, for anyone, no caller | file egress | URL dies (404) when the file is deleted |

Use the HTTP action: raw bytes, no-store, and the session check runs in it. The local backend logged `networkEgressBytes: 0` for it, so I could not see how the cloud bills its response.

### 10. Route expiry

`pnpm q10`. `expireRoutes` reads `by_expiry` in pages (`gte 0, lt now`, so rows with no samples are skipped), deletes each file, sets `samples` to null with a new commit timestamp, and reports whether more remain. With 2 a page it took 3 pages for 5 routes. A second phone saw all 5 expiries after its cursor, the trip that ended today kept its route, scores were kept, and a second run found nothing. A trip uploaded 100 days after it ended was stored without its file. Download functions also refuse an expired route even if the job has not run (`routes.ts` `routeFile`).

## Changes the plan needs

1. **Round positions on the phone when they are recorded, and make the codec lossless.** Round latitude and longitude to 6 places (about 0.11 m) where the fix is paired with a sample, before storage and scoring. Drop "rounded at upload". Evidence: question 3.
2. **Set the app's file cap far below 12 MiB, and enforce it on the phone before sending.** Suggest 4 MiB (about 120 hours). An oversized mutation over WebSocket hangs every call on that client for the life of the process. Replace "1 MB, about 29 hours", and drop the upload URL fallback.
3. **Keep the exact bytes of an unconfirmed upload on the phone.** The server dedupes on the file's hash. If the phone re-encodes after an app update (new codec, new fflate), the retry differs and answers `conflict`. Store the encoded file, or the hash and encoder version, with the outbox row. Treat `conflict` as "read the server's copy", not as a failure.
4. **Give each edit an id.** Store the last applied edit id on the trip; a resend with the same id answers `edited`.
5. **Define the cursor as `(changedAt, _creationTime)` and read `limit + 1`.** The index `(userId, changedAt)` already orders ties by `_creationTime`. Ties are normal: every row one mutation writes shares a timestamp.
6. **Fix the rolling score costs.** Per-driver document: about 18 KB an upload, not 9. Simple: about 60 KB. Trips only: about 1.3 KB plus the driver read. Trips-only capacity is about 13,000 drivers per GiB, not 4,000; with friends 210 to 430.
7. **Make scoring importable on the server before stage 2.** Change `src/features/score/events.ts:1` to import from `@/features/location/geo` (or split the barrel). Today the server cannot share the code.
8. **Serve routes from an HTTP action.** Not a query (cannot read bytes) and not a mutation (a write transaction for a read). Count two function calls per download.
9. **Check the declared counts against the file header on the server.** The counts are outside the compressed body, so the check costs no inflation. Today the server stores whatever counts the phone declares.
10. **The phone does not need SHA-256.** The server hashes in the mutation.

Not now: chunked or resumable upload, outside object storage, server-side decoding of trip files.

## What only a phone can answer

1. fflate encode and decode of a 2 hour and an 8 hour trip on Hermes, release build: time, peak memory, and that the bytes equal the Node output for the same rows.
2. That two encodes of the same stored trip on Hermes, across an app restart, give identical bytes.
3. That rounding positions at record time gives the same doubles on Hermes as on V8 (`Math.round(v * 1e6) / 1e6`).
4. `ConvexReactClient` upload of a 300 KB trip on cellular: time, and the cost of base64 encoding the bytes in JS.
5. The lost-reply path for real: send, kill the app from the switcher before the reply, relaunch, confirm one trip and the stored answer.
6. iOS suspending the app mid-upload in the background: does the mutation reach the server, and does the retry on foreground behave as in question 5.
7. Restore of 200 summaries into SQLite, then opening one trip: download through the HTTP action, decode, insert 26,000 sample rows, time it.
8. `rescoreStale` leaving a restored trip without samples alone (plan stage 1 change), then a formula version bump.
9. The size of a recorded drive. Every size here is from synthetic GPS noise.
10. Signing in inside an automated emulator run, which the sync budget check needs.

## What I could not run

- Billing: database storage with index copies, function-call billing for live query reruns, and whether cloud usage equals the local backend's `usageStats`.
- A reconnect burst and the 16 concurrent mutation limit (no load test, by the brief).
- Backups, deletion marker retention and the full id comparison, rolling score refresh when a trip leaves the window, account deletion, auth.

## Run it again

```sh
cd spikes/convex
pnpm install --ignore-workspace
pnpm q2 && pnpm q3                 # codec and scoring, no backend needed
pnpm backend                       # second terminal; first run downloads the local backend
pnpm q1; pnpm q4; pnpm q5; pnpm q6; pnpm q7; pnpm q8; pnpm q9; pnpm q10
```

`pnpm backend` sets `HOME` to `spikes/convex/.home`, so it never sees a Convex login and keeps its state in `spikes/convex/.convex`. Stop it with Ctrl-C. `q1` takes a few minutes because each oversized WebSocket try waits 20 s.
