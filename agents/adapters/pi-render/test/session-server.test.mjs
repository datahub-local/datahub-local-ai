// End-to-end test of the session server's authoring + artifact contract, with a
// stub `pi` on PATH so no model, engine or ffmpeg is needed. Exercises the MP4
// path (no transcode); the format helpers are covered by session-lib.test.mjs.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile, chmod, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_GATEWAY_STREAM_TIMEOUT_MS,
  DEFAULT_RETRY,
  DEFAULT_MODEL_MAX_TOKENS,
} from "../session-lib.mjs";

const serverPath = fileURLToPath(new URL("../session-server.mjs", import.meta.url));
const port = 18000 + Math.floor(Math.random() * 2000);
const base = `http://127.0.0.1:${port}`;
const gatewayPort = port + 1;
const gatewayBase = `http://127.0.0.1:${gatewayPort}/v1`;
// A still of a clip needs ffmpeg, which CI does not install: the tests that need one say so
// and skip rather than fail for the environment's sake.
const hasFfmpeg = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;

let dir;
let child;
let workspace;
let serverLog = "";

// A stand-in for Pi: it writes the two files the real agent writes, in its cwd
// (the per-run directory), and reports on stdout. It also records the prompt it was
// handed, so the test can assert the author/edit instruction the server chose. With
// `--no-tools` it writes no artifact and answers a plan, as a plan turn must.
const STUB_PI = `#!/usr/bin/env node
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const args = process.argv.slice(2);
const prompt = process.argv.at(-1) || "";
const noTools = args.includes("--no-tools");
fs.writeFileSync("prompt.txt", prompt);
fs.writeFileSync("args.log", args.join("\\n"));
fs.appendFileSync("prompts.log", prompt + "\\n---TURN---\\n");
if (!noTools) {
  fs.writeFileSync("index.html", "<div>stub</div>");
  fs.writeFileSync("out.html", "<html>stub deck</html>");
  fs.writeFileSync("out.mp4", Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70]));
  fs.writeFileSync("out.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  fs.writeFileSync("review-1.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  // A format change needs a render ffmpeg can read; the eight-byte header above is only
  // enough for the paths that must NOT transcode. The test that asks for png says so.
  if (prompt.includes("VALID_MP4")) {
    const made = spawnSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i",
      "color=c=black:s=64x64:d=1:r=30", "-pix_fmt", "yuv420p", "-y", "out.mp4"]);
    if (made.status !== 0) process.exit(3);
  }
}
// The failure path: Pi reports a stalled model call as one word of its own, and
// names no endpoint unless the server adds it.
if (prompt.includes("FAIL_PROBE")) {
  process.stderr.write("noise before the reason\\nstream terminated by peer");
  process.exit(9);
}
if (noTools) {
  if (prompt.includes("form-options turn")) {
    process.stdout.write(JSON.stringify({ options: [
      { id: "launch", form: "launch", focus: "the release and its three capabilities", why: "the post announces a release", sketch: "a badge and three chips" },
      { id: "sequence", form: "story", focus: "the migration loop, one beat per phase", why: "the loop is a sequence", sketch: "three beats, one per phase" },
    ] }));
  } else if (prompt.includes("plan-options turn")) {
    process.stdout.write(JSON.stringify({ options: [
      { id: "first", plan: {
        form: "diagram", subject: "a plan subject", question: "does the plan parse?",
        scenes: [{ n: 1, beat: "one beat", line: "one line", device: "one device", motion: "one motion", transition: "one cut" }],
        close: { line: "the conclusion", source: "example.invalid" }, arc: "question to close",
      } },
      { id: "second", plan: {
        form: "diagram", subject: "a second subject", question: "does the second parse?",
        scenes: [{ n: 1, beat: "another beat", line: "another line", device: "another device", motion: "another motion", transition: "another cut" }],
        close: { line: "another conclusion", source: "" }, arc: "another question to close",
      } },
    ] }));
  } else {
    process.stdout.write(JSON.stringify({
      form: "poster",
      subject: "a plan subject",
      question: "does the plan parse?",
      scenes: [{ n: 1, beat: "one beat", line: "one line", device: "one device", motion: "one motion", transition: "one cut" }],
      close: { line: "the conclusion", source: "example.invalid" },
      arc: "question to close",
    }));
  }
} else {
  process.stdout.write("rendered 1 frame");
}
`;

// A stand-in for the gateway's chat endpoint: it answers the critic's call with the verdict
// the test asked for, and counts the calls so a bound can be asserted.
let gatewayCalls = 0;
let gatewayAnswer = () => "{\"verdict\": \"ok\", \"findings\": []}";
let gateway;

async function startGateway(port) {
  const http = await import("node:http");
  gateway = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      gatewayCalls += 1;
      const answer = gatewayAnswer(body);
      if (answer === null) {
        res.writeHead(500, { "content-type": "application/json" }).end("{}");
        return;
      }
      const payload = JSON.stringify({ choices: [{ message: { role: "assistant", content: answer } }] });
      res.writeHead(200, { "content-type": "application/json" }).end(payload);
    });
  });
  await new Promise((r) => gateway.listen(port, "127.0.0.1", r));
}

async function waitForHealth(timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${base}/healthz`);
      if (r.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("session server did not become healthy");
}

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "pi-render-"));
  const home = join(dir, "home");
  workspace = join(dir, "workspace");
  const bin = join(dir, "bin");
  const vendor = join(dir, "vendor");
  await mkdir(home, { recursive: true });
  await mkdir(workspace, { recursive: true });
  await mkdir(bin, { recursive: true });
  await mkdir(vendor, { recursive: true });
  await writeFile(join(vendor, "gsap.min.js"), "/* staged gsap */");
  const pi = join(bin, "pi");
  await writeFile(pi, STUB_PI);
  await chmod(pi, 0o755);
  child = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      HOME: home,
      SYMPOZIUM_WORKSPACE: workspace,
      SYMPOZIUM_VENDOR_DIR: vendor,
      SYMPOZIUM_SESSION_PORT: String(port),
      SYMPOZIUM_GITHUB_MCP_URL: "http://github.invalid/mcp",
      SYMPOZIUM_FIRECRAWL_MCP_URL: "http://firecrawl.invalid/mcp",
      SYMPOZIUM_HARNESS_CONTRACT_VERSION: "v1alpha2",
      MODEL_NAME: "stub",
      MODEL_BASE_URL: gatewayBase,
      OPENAI_API_KEY: "stub",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stderr.on("data", (chunk) => {
    serverLog += chunk.toString();
  });
  await startGateway(gatewayPort);
  await waitForHealth();
});

after(async () => {
  gateway?.close();
  child?.kill("SIGTERM");
  await rm(dir, { recursive: true, force: true });
});

test("an authoring turn writes into its own run directory and returns its artifact", async () => {
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "make a card" }], session_id: "run_a" }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.choices[0].message.content, "rendered 1 frame");

  const art = await fetch(`${base}/artifacts/run_a/out.mp4`);
  assert.equal(art.status, 200);
  assert.equal(art.headers.get("content-type"), "video/mp4");
  const bytes = Buffer.from(await art.arrayBuffer());
  assert.deepEqual([...bytes], [0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70]);
});

test("a turn reports the container it served and why nothing was conformed", async () => {
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      messages: [{ role: "user", content: "make a card" }],
      session_id: "run_note",
      format: "mp4",
      fps: 30,
      width: 1280,
      height: 720,
      frames: 360,
      durationSeconds: 12,
    }),
  });
  assert.equal(res.status, 200, "a container that cannot be read never fails the turn");
  const body = await res.json();
  // The stub writes eight bytes of ftyp rather than a clip, and CI installs no ffmpeg:
  // either way the render's container cannot be read, so the note says so and the caller
  // still receives the bytes the engine produced.
  assert.equal(body.conformance.frame, "1280x720");
  assert.equal(body.conformance.fit, "unknown");
  assert.ok(body.conformance.reason, "an unreadable render says why it is unknown");
  assert.equal(body.conformance.durationSeconds, 12);
  assert.equal(body.conformance.short, false, "nothing is claimed about a length nobody read");
  const art = await fetch(`${base}/artifacts/run_note/out.mp4`);
  assert.equal(art.status, 200);
});

test("the vendored GSAP is staged beside the composition", async () => {
  // `<script src="gsap.min.js">` resolves as a sibling; an absolute /opt path 404s.
  const staged = await readFile(join(dir, "workspace", "runs", "run_a", "gsap.min.js"), "utf8");
  assert.equal(staged, "/* staged gsap */");
});

test("the session writes Pi's retry, idle-timeout and compaction settings", async () => {
  // Without this file Pi runs on the vendor's defaults (300s idle timeout, three
  // retries, a 16k compaction reserve) because `--session-dir` and the agent directory
  // are the only config Pi reads; the tuned window is what lets a stalled model call be
  // retried, and the reserve is what leaves the answer room.
  const settings = JSON.parse(await readFile(join(dir, "home", ".pi/agent/settings.json"), "utf8"));
  assert.equal(settings.httpIdleTimeoutMs, DEFAULT_RETRY.idleTimeoutMs);
  assert.ok(
    settings.httpIdleTimeoutMs > DEFAULT_GATEWAY_STREAM_TIMEOUT_MS,
    "the composer must outlast the gateway's streaming timeout"
  );
  assert.deepEqual(settings.retry, {
    enabled: true,
    maxRetries: DEFAULT_RETRY.maxRetries,
    baseDelayMs: DEFAULT_RETRY.baseDelayMs,
    maxAgentDelayMs: DEFAULT_RETRY.maxAgentDelayMs,
  });
  assert.equal(settings.compaction.enabled, true);
  assert.equal(
    settings.compaction.reserveTokens,
    147_456,
    "the reserve leaves room for the answer cap and its margin"
  );
});

test("a deck turn serves the deck and its paired video", async () => {
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "make a deck" }], session_id: "run_deck", format: "html" }),
  });
  assert.equal(res.status, 200);
  const deck = await fetch(`${base}/artifacts/run_deck/out.html`);
  assert.equal(deck.status, 200);
  assert.equal(deck.headers.get("content-type"), "text/html");
  assert.equal(await deck.text(), "<html>stub deck</html>");
  const video = await fetch(`${base}/artifacts/run_deck/out.mp4`);
  assert.equal(video.status, 200);
  assert.equal(video.headers.get("content-type"), "video/mp4");
});

test("a second run does not overwrite the first", async () => {
  await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "again" }], session_id: "run_b" }),
  });
  const first = await fetch(`${base}/artifacts/run_a/out.mp4`);
  const second = await fetch(`${base}/artifacts/run_b/out.mp4`);
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
});

test("Pi runs with tools but without skill or extension discovery", async () => {
  // Tools are the job. Discovery is not: no skills or extensions are installed, and one
  // found in the run directory or HOME would be a second, unversioned contract beside the
  // engine's own docs. This asserts the flags rather than trusting the arg list by eye.
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "make a card" }], session_id: "run_args" }),
  });
  assert.equal(res.status, 200);
  const args = await readFile(join(workspace, "runs", "run_args", "args.log"), "utf8");
  for (const flag of ["--no-prompt-templates", "--no-skills", "--no-extensions"]) {
    assert.ok(args.includes(flag), `Pi was not run with ${flag}`);
  }
  assert.ok(!args.includes("--no-tools"), "Pi was run without tools; authoring needs them");
});

test("Pi starts with the catalog client and only the built-in one", async () => {
  // The built-in MCP client is an extension, so `--no-extensions` removes it unless it is
  // loaded back explicitly. The servers are the image's own read-only config.
  const args = await readFile(join(workspace, "runs", "run_args", "args.log"), "utf8");
  assert.ok(args.includes("-e\nbuiltin:mcp"), `Pi was run without the MCP client: ${args}`);
  const mcp = JSON.parse(await readFile(join(dir, "home", ".pi/agent/mcp.json"), "utf8"));
  assert.deepEqual(Object.keys(mcp.mcpServers).sort(), ["firecrawl", "github"]);
  assert.equal(mcp.mcpServers.github.url, "http://github.invalid/mcp");
  assert.equal(mcp.mcpServers.github.exposure, "hidden");
  assert.equal(mcp.mcpServers.github.toolExposure.get_file_contents, "direct");
  assert.equal(mcp.mcpServers.github.toolExposure.push_files, undefined);
});

test("the second turn in a session is an edit, not a fresh authoring", async () => {
  // The server follows the directory, not the caller: after turn 1 wrote
  // index.html, turn 2 must be told to edit it in place.
  const turn = (content) =>
    fetch(`${base}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content }], session_id: "run_iter" }),
    });
  assert.equal((await turn("make a card")).status, 200);
  const firstPrompt = await readFile(join(dir, "workspace", "runs", "run_iter", "prompt.txt"), "utf8");
  assert.ok(firstPrompt.includes("Write the composition to `index.html`"), "the first turn authors");
  assert.ok(!firstPrompt.includes("earlier turn"), "the first turn claims no prior work");

  assert.equal((await turn("make the headline bigger")).status, 200);
  const secondPrompt = await readFile(join(dir, "workspace", "runs", "run_iter", "prompt.txt"), "utf8");
  assert.ok(secondPrompt.includes("earlier turn"), "the second turn is an edit");
  assert.ok(secondPrompt.includes("in place"), "the edit keeps the rest");
  assert.ok(secondPrompt.includes("make the headline bigger"), "the change reaches the composer");
  // The turn is still served from the same directory and the artifact is refreshed.
  assert.equal((await fetch(`${base}/artifacts/run_iter/out.mp4`)).status, 200);
});

test("the artifact route refuses traversal and unknown names", async () => {
  assert.equal((await fetch(`${base}/artifacts/run_a/../out.mp4`)).status, 404);
  assert.equal((await fetch(`${base}/artifacts/run_a/index.html`)).status, 404);
  assert.equal((await fetch(`${base}/artifacts/run_a/out.txt`)).status, 404);
  assert.equal((await fetch(`${base}/artifacts/nope/out.mp4`)).status, 404);
});

test("a failed turn names the model endpoint and Pi's own reason", async () => {
  // Pi's account of an exhausted retry window is its stream plumbing's word, so
  // the endpoint has to come from the server: a caller reading the run record
  // must be able to tell a stalled model call from a bad brief.
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "FAIL_PROBE" }], session_id: "run_fail" }),
  });
  assert.equal(res.status, 400);
  const { error } = await res.json();
  assert.match(error.message, /Pi exited 9/);
  assert.ok(error.message.includes(gatewayBase), `the endpoint is named: ${error.message}`);
  assert.ok(error.message.includes("stream terminated by peer"), `the reason is carried: ${error.message}`);
});


test("a pre-turn failure is logged, not only answered", async () => {
  // The failure injection that exercised the studio's fallback was a regular file where the
  // run directory belongs, and this is that shape: the turn dies before Pi starts, so Pi's
  // output says nothing and the 400 body is the only account -- which the caller may drop.
  await mkdir(join(workspace, "runs"), { recursive: true });
  await writeFile(join(workspace, "runs", "run_blocked"), "");
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "make a card" }], session_id: "run_blocked" }),
  });
  assert.equal(res.status, 400);
  const { error } = await res.json();
  assert.match(error.message, /EEXIST/);
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline && !/turn failed: .*EEXIST/.test(serverLog)) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.match(serverLog, /sympozium pi render session: turn failed: .*EEXIST/, "the pod log names the reason");
});


test("a turn reports the stills a critic can look at", async () => {
  // The contract is the field: which stills exist depends on the tools the pod has (a
  // browser for a document, ffmpeg for a clip), and the studio fetches the names it is given.
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "make a card" }], session_id: "run_stills", format: "mp4" }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(Array.isArray(body.stills), "the stills are reported");
});

test("a turn reports the deterministic gate as data on the asset", async () => {
  // The gate is evidence, not a verdict: every turn carries what the engine, the decoder and
  // the DOM could say, and a part that could not run reports that rather than a clean result.
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "make a card" }], session_id: "run_gate", durationSeconds: 12 }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();

  // `check` shape: either a parsed envelope or an absence with a reason. CI has no engine,
  // so the common case here is `ran: false`, and that must be legible.
  assert.equal(typeof body.check.ran, "boolean");
  assert.equal(typeof body.check.ok, "boolean");
  assert.deepEqual(Object.keys(body.check.counts).sort(), ["error", "info", "warning"]);
  assert.ok(Array.isArray(body.check.findings));
  if (!body.check.ran) assert.ok(body.check.reason, "a check that did not run says why");

  // `signals` shape: the detector's spans, always present, with the coverage the stills got.
  for (const key of ["freeze", "black", "cuts", "scenes"]) assert.ok(Array.isArray(body.signals[key]), key);
  assert.equal(typeof body.signals.scenesSeen, "number");
  assert.equal(typeof body.signals.scenesCovered, "number");

});

test("a medium the engine cannot check says so instead of reporting clean", async () => {
  // A standalone SVG is not a composition the engine validates; the asset must record the
  // absence (design: an animated type with no gate is `MOTION_GATE: absent`, not a pass).
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "make an svg" }], session_id: "run_svg_gate", format: "svg" }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.check, {
    ran: false,
    ok: false,
    reason: "the engine does not check this medium",
    counts: { error: 0, warning: 0, info: 0 },
    findings: [],
  });
  assert.deepEqual(body.signals, { freeze: [], black: [], cuts: [], scenes: [], scenesSeen: 0, scenesCovered: 0 });
  assert.equal("sheet" in body, false, "an authored document has no clip to sheet");
});

test("a clip turn offers a 1 fps contact sheet of the whole render", { skip: !hasFfmpeg && "ffmpeg is not installed" }, async () => {
  // One frame per second in one image: the stills sample the clip, the sheet covers it, so a
  // defect between two stills is still on the sheet. VALID_MP4 makes the stub write a clip
  // ffmpeg can read; without ffmpeg there is no sheet at all, which is the skip.
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      messages: [{ role: "user", content: "make a card VALID_MP4" }],
      session_id: "run_sheet",
      format: "mp4",
      durationSeconds: 12,
    }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.sheet, "review-sheet.jpg");
  const sheet = await fetch(`${base}/artifacts/run_sheet/review-sheet.jpg`);
  assert.equal(sheet.status, 200, "the sheet is served beside the artifact");
  assert.equal(sheet.headers.get("content-type"), "image/jpeg");
  assert.ok((await sheet.arrayBuffer()).byteLength > 0);
});

test("a turn whose artifact is not a clip offers no sheet", async () => {
  // The stub writes eight bytes of ftyp, so ffmpeg cannot read it even where it is installed;
  // either way there is no sheet, and the field is omitted rather than reporting a name.
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "make a card" }], session_id: "run_nosheet", format: "mp4" }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal("sheet" in body, false);
});

test("the artifact route serves the stills beside the artifact, and nothing else", async () => {
  // The stub render leaves a still behind, so this needs neither a browser nor ffmpeg.
  const still = await fetch(`${base}/artifacts/run_a/review-1.png`);
  assert.equal(still.status, 200);
  assert.equal(still.headers.get("content-type"), "image/png");
  assert.equal((await fetch(`${base}/artifacts/run_a/review-1.html`)).status, 404);
  assert.equal((await fetch(`${base}/artifacts/run_a/prompt.txt`)).status, 404);
});

test("a still that was not written this turn is not offered, and the earlier frame is cleared", async () => {
  // The output name is fixed and a session reuses its run directory, so a capture that
  // wrote nothing would leave the previous turn's frame to be served as this turn's still
  // (measured 2026-10-17, run 13785: turns 1 and 2 both offered review-final.jpg at turn
  // 0's mtime). Here the capture cannot produce a file, and the planted one must be gone
  // rather than offered.
  const runDir = join(dir, "workspace", "runs", "run_stale");
  await mkdir(runDir, { recursive: true });
  await writeFile(join(runDir, "review-final.jpg"), "the previous turn's frame");
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "make a card" }], session_id: "run_stale", format: "mp4" }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(!body.stills.includes("review-final.jpg"), `a stale frame was offered: ${JSON.stringify(body.stills)}`);
  await assert.rejects(readFile(join(runDir, "review-final.jpg")), "the earlier turn's frame must not stand in");
  assert.equal((await fetch(`${base}/artifacts/run_stale/review-final.jpg`)).status, 404);
});

test("a still png type hands back its artifact as the still", { skip: !hasFfmpeg && "ffmpeg is not installed" }, async () => {
  // A png is the transcode's output, so this is the one case where the render must be a
  // clip ffmpeg can read; VALID_MP4 makes the stub write one. Without ffmpeg there is no
  // png at all, which is what the skip says.
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "make a card VALID_MP4" }], session_id: "run_png", format: "png" }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.stills, ["out.png"]);
  assert.equal("sheet" in body, false, "a still png is not a clip");
  assert.equal((await fetch(`${base}/artifacts/run_png/out.png`)).status, 200);
});

test("a plan turn returns the storyboard and writes no artifact", async () => {
  // The plan is evidence before the expensive turn: Pi runs with no tools, the answer is
  // parsed, and nothing below the branch (transcode, check, stills) runs at all.
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      task: "plan",
      messages: [{ role: "user", content: "make a card" }],
      session_id: "run_plan",
      format: "mp4",
    }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.plan.form, "poster");
  assert.equal(body.plan.scenes.length, 1);
  assert.equal(body.plan.mode, "sequence", "a plan turn with no mode is a sequence");
  assert.ok(body.raw.includes('"form"'), "the raw answer is returned for diagnosis");
  assert.equal("error" in body, false, "a readable plan reports no error");
  for (const field of ["stills", "conformance", "check", "signals", "sheet"]) {
    assert.equal(field in body, false, `a plan turn reported ${field}`);
  }

  // The turn's own request: no tools, the caller's brief, the plan instruction, and not
  // the authoring method's render command.
  const planArgs = await readFile(join(workspace, "args.log"), "utf8");
  assert.ok(planArgs.split("\n").includes("--no-tools"), "the plan turn could write and render");
  const prompt = await readFile(join(workspace, "prompt.txt"), "utf8");
  assert.ok(prompt.includes("make a card"), "the caller's brief reaches the plan turn");
  assert.match(prompt, /run no render/);
  assert.match(prompt, /one idea per scene/i);
  assert.match(prompt, /This plan's mode is sequence/);
  assert.ok(!prompt.includes("hyperframes render"), "the plan turn carried the authoring method");

  // A plan-only session leaves no run directory and serves no artifact.
  assert.equal((await fetch(`${base}/artifacts/run_plan/out.mp4`)).status, 404);
  await assert.rejects(readFile(join(workspace, "runs", "run_plan", "index.html")), "a plan turn wrote a composition");

  // An absent task is still the authoring turn.
  const authoring = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "make a card" }], session_id: "run_after_plan" }),
  });
  assert.equal(authoring.status, 200);
  const authored = await authoring.json();
  assert.ok(Array.isArray(authored.stills), "a request with no task takes the authoring path");
  const authoringArgs = await readFile(join(workspace, "runs", "run_after_plan", "args.log"), "utf8");
  assert.ok(!authoringArgs.split("\n").includes("--no-tools"), "the authoring turn lost its tools");
});

test("an ambient plan turn plans one page and writes no artifact", async () => {
  // The mode is the caller's: the same stub answer is read as parts, and one answered as
  // `beat` is read as `part` rather than rejected for the sequence vocabulary's field name.
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      task: "plan",
      mode: "ambient",
      messages: [{ role: "user", content: "draw the loop" }],
      session_id: "run_plan_ambient",
      format: "svg",
    }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.plan.mode, "ambient");
  assert.equal(body.plan.scenes[0].part, "one beat");
  assert.equal("error" in body, false, "a readable ambient plan reports no error");

  const prompt = await readFile(join(workspace, "prompt.txt"), "utf8");
  assert.match(prompt, /This plan's mode is ambient/);
  assert.match(prompt, /one page/i);
  assert.match(prompt, /one idea per part/i);
  assert.equal((await fetch(`${base}/artifacts/run_plan_ambient/out.svg`)).status, 404);
  await assert.rejects(
    readFile(join(workspace, "runs", "run_plan_ambient", "out.svg")),
    "an ambient plan turn wrote a composition"
  );
});

test("a plan mode outside the two is refused, not guessed at", async () => {
  for (const mode of ["cinematic", "SEQUENCE"]) {
    const res = await fetch(`${base}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        task: "plan",
        mode,
        messages: [{ role: "user", content: "make a card" }],
        session_id: "run_plan_bad",
      }),
    });
    assert.equal(res.status, 400, `${mode} was accepted`);
    const body = await res.json();
    assert.match(body.error.message, /unknown plan mode/);
  }
});

test("a forms turn returns the form options and writes no artifact", async () => {
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      task: "forms",
      options: 2,
      messages: [{ role: "user", content: "announce the GA" }],
      session_id: "run_forms",
      format: "mp4",
    }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.forms.map((f) => f.form), ["launch", "story"]);
  assert.equal(body.forms[0].id, "launch");
  assert.equal("error" in body, false, "readable options report no error");
  for (const field of ["plan", "plans", "stills", "conformance", "check", "signals", "sheet"]) {
    assert.equal(field in body, false, `a forms turn reported ${field}`);
  }
  const args = await readFile(join(workspace, "args.log"), "utf8");
  assert.ok(args.split("\n").includes("--no-tools"), "the forms turn could write and render");
  const prompt = await readFile(join(workspace, "prompt.txt"), "utf8");
  assert.ok(prompt.includes("announce the GA"), "the caller's brief reaches the forms turn");
  assert.match(prompt, /form-options turn/i);
  assert.match(prompt, /up to 2 options/);
  assert.equal((await fetch(`${base}/artifacts/run_forms/out.mp4`)).status, 404);
  await assert.rejects(readFile(join(workspace, "runs", "run_forms", "index.html")), "a forms turn wrote a composition");
});

test("a plans turn returns storyboards for the chosen form and writes no artifact", async () => {
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      task: "plans",
      form: "diagram",
      options: 3,
      messages: [{ role: "user", content: "draw the loop" }],
      session_id: "run_plans",
      format: "mp4",
    }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.plans.map((p) => p.id), ["first", "second"]);
  assert.equal(body.plans[0].plan.form, "diagram");
  assert.equal(body.plans[1].plan.subject, "a second subject");
  assert.equal("error" in body, false);
  for (const field of ["plan", "forms", "stills", "conformance", "check", "signals", "sheet"]) {
    assert.equal(field in body, false, `a plans turn reported ${field}`);
  }
  const args = await readFile(join(workspace, "args.log"), "utf8");
  assert.ok(args.split("\n").includes("--no-tools"), "the plans turn could write and render");
  const prompt = await readFile(join(workspace, "prompt.txt"), "utf8");
  assert.ok(prompt.includes("draw the loop"), "the caller's brief reaches the plans turn");
  assert.match(prompt, /plan-options turn/i);
  assert.match(prompt, /the diagram form/);
  assert.equal((await fetch(`${base}/artifacts/run_plans/out.mp4`)).status, 404);
  await assert.rejects(readFile(join(workspace, "runs", "run_plans", "index.html")), "a plans turn wrote a composition");
});

test("a plans turn without a form is refused, not guessed at", async () => {
  for (const form of [undefined, "infographic"]) {
    const res = await fetch(`${base}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        task: "plans",
        ...(form ? { form } : {}),
        messages: [{ role: "user", content: "draw it" }],
        session_id: "run_plans_bad",
      }),
    });
    assert.equal(res.status, 400, `${form ?? "no form"} was accepted`);
    const body = await res.json();
    assert.match(body.error.message, /unknown form/);
  }
});
