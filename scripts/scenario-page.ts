/**
 * Renders a scenario run's index.html: one static page with inline CSS and no scripts. Media and logs
 * are relative links into the run folder, so the folder can be zipped or copied and still open.
 */
import type { PassedStep, Report, StoppedStep } from "./scenario.ts";

/** Escapes text for HTML content and attribute values. */
function escape(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

const outcomeLabels = {
  passed: "Passed",
  failed: "Failed",
  "could-not-run": "Could not run",
} as const satisfies Record<Report["outcome"], string>;

/** One finished step: name, time, and the screenshot taken right after it. */
function passedStep(step: PassedStep) {
  return `<li class="step passed">
  <h3><span class="mark">pass</span> ${escape(step.name)} <small>${seconds(step.durationMs)}</small></h3>
  <a href="${escape(step.screenshot)}"><img src="${escape(step.screenshot)}" alt="Screen after: ${escape(step.name)}" loading="lazy"></a>
</li>`;
}

/** The step that stopped the run, with the error, the screen, and the accessibility tree at that moment. */
async function stoppedStep(
  step: StoppedStep,
  mark: string,
  readSnapshot: (file: string) => Promise<string>,
) {
  const snapshot = step.snapshot === null ? null : await readSnapshot(step.snapshot);
  return `<li class="step stopped">
  <h3><span class="mark">${mark}</span> ${escape(step.name)} <small>${seconds(step.durationMs)}</small></h3>
  <pre class="error">${escape(step.error)}</pre>
  ${step.screenshot ? `<a href="${escape(step.screenshot)}"><img src="${escape(step.screenshot)}" alt="Screen when the step stopped" loading="lazy"></a>` : "<p>No screenshot could be taken.</p>"}
  ${snapshot === null ? "<p>No accessibility snapshot could be taken.</p>" : `<details open><summary>Accessibility snapshot at that moment</summary><pre>${escape(snapshot)}</pre></details>`}
</li>`;
}

/** Builds the page. `readSnapshot` loads a snapshot file from the run folder so the page can show it inline. */
export async function renderPage(report: Report, readSnapshot: (file: string) => Promise<string>) {
  const stopped =
    report.outcome === "passed"
      ? ""
      : report.failure === null
        ? ""
        : await stoppedStep(
            report.failure,
            report.outcome === "failed" ? "fail" : "stopped",
            readSnapshot,
          );
  const skipped =
    report.outcome === "passed"
      ? ""
      : report.skipped
          .map(
            (name) =>
              `<li class="step skipped"><h3><span class="mark">not run</span> ${escape(name)}</h3></li>`,
          )
          .join("\n");
  const reason =
    report.outcome === "passed"
      ? ""
      : `<pre class="error">${escape(report.outcome === "failed" ? report.failure.error : report.reason)}</pre>`;
  const retried =
    report.firstAttempt === null
      ? ""
      : `<p>${report.outcome === "passed" ? "Passed on a second attempt" : "Second attempt"}. The <a href="../${escape(report.firstAttempt.runId)}/index.html">first attempt</a> could not run:</p>
<pre class="error">${escape(report.firstAttempt.reason)}</pre>`;
  const dialogs =
    report.acceptedDialogs.length === 0
      ? ""
      : `<p>The driver accepted a known system dialog that covered the app:</p>
<ul>${report.acceptedDialogs.map(({ dialog, button, step }) => `<li>${escape(dialog)}, with "${escape(button)}", during "${escape(step)}"</li>`).join("")}</ul>`;
  const commit =
    report.commit === null
      ? "unknown"
      : `<code>${escape(report.commit.slice(0, 12))}</code>${report.dirty ? " with uncommitted changes" : report.dirty === false ? ", clean tree" : ""}`;
  const videos =
    report.videos.length === 0
      ? "<p>No video was recorded.</p>"
      : report.videos
          .map(
            (video) =>
              `<video controls preload="metadata" src="${escape(video)}"></video><p><a href="${escape(video)}">${escape(video)}</a></p>`,
          )
          .join("\n");
  const logs = [...report.logs, "report.json"]
    .map((log) => `<li><a href="${escape(log)}">${escape(log)}</a></li>`)
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(report.scenario || "Scenario")}: ${outcomeLabels[report.outcome]}</title>
<style>
:root { --bg: #ffffff; --fg: #111111; --muted: #5c5c5c; --line: #dddddd; --pass: #1a7f37; --fail: #c62828; --stop: #9a6700; --code: #f4f4f4; color-scheme: light dark; }
@media (prefers-color-scheme: dark) { :root { --bg: #000000; --fg: #ffffff; --muted: #a8a8a8; --line: #333333; --pass: #4ac26b; --fail: #ff6b6b; --stop: #e3b341; --code: #161616; } }
* { box-sizing: border-box; }
body { margin: 0 auto; max-width: 960px; padding: 16px; background: var(--bg); color: var(--fg); font: 16px/1.5 system-ui, sans-serif; }
h1 { font-size: 1.4rem; margin: 0 0 4px; overflow-wrap: anywhere; }
h2 { font-size: 1.1rem; margin: 28px 0 8px; }
h3 { font-size: 1rem; margin: 0 0 8px; }
small, .muted { color: var(--muted); font-weight: normal; }
.outcome { display: inline-block; padding: 2px 10px; border-radius: 4px; font-weight: 600; color: var(--bg); }
.outcome.passed { background: var(--pass); } .outcome.failed { background: var(--fail); } .outcome.could-not-run { background: var(--stop); }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 4px 12px; margin: 16px 0; }
dt { color: var(--muted); } dd { margin: 0; overflow-wrap: anywhere; }
ol { list-style: none; padding: 0; margin: 0; }
.step { border-top: 1px solid var(--line); padding: 16px 0; }
.mark { font-size: 0.8rem; text-transform: uppercase; font-weight: 700; margin-right: 6px; }
.passed .mark { color: var(--pass); } .stopped .mark { color: var(--fail); } .skipped .mark { color: var(--muted); }
img, video { display: block; max-width: 100%; width: 320px; height: auto; border: 1px solid var(--line); border-radius: 6px; }
video { width: 360px; }
pre { background: var(--code); padding: 12px; border-radius: 6px; overflow-x: auto; font-size: 0.8rem; white-space: pre-wrap; overflow-wrap: anywhere; }
pre.error { border-left: 4px solid var(--fail); }
a { color: inherit; }
</style>
</head>
<body>
<h1>${escape(report.scenario || "(no scenario named)")}</h1>
<p class="muted">${escape(report.description ?? "The scenario was not loaded.")}</p>
<p><span class="outcome ${report.outcome}">${outcomeLabels[report.outcome]}</span></p>
${reason}
${retried}
${dialogs}
<dl>
<dt>Commit</dt><dd>${commit}</dd>
<dt>Device</dt><dd>${escape(report.device ?? "none")}</dd>
<dt>Started</dt><dd>${escape(report.startedAt)}</dd>
<dt>Duration</dt><dd>${seconds(report.durationMs)}</dd>
<dt>Run</dt><dd><code>${escape(report.runId)}</code></dd>
<dt>Attempt</dt><dd>${report.firstAttempt === null ? "first" : "second"}</dd>
</dl>
<h2>Steps</h2>
<ol>
${report.steps.map(passedStep).join("\n")}
${stopped}
${skipped}
</ol>
<h2>Video</h2>
${videos}
<h2>Logs</h2>
<ul>
${logs}
</ul>
</body>
</html>
`;
}
