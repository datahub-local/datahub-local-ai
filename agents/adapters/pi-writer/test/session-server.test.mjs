// End-to-end test of the writer session server's turn, artifact and proxy contract,
// with a stub `pi` on PATH so no model and no network are needed.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, readdir, copyFile, writeFile, chmod, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { postWordCount } from "../session-lib.mjs";

const serverPath = fileURLToPath(new URL("../session-server.mjs", import.meta.url));
const promptsDir = fileURLToPath(new URL("../prompts", import.meta.url));
const port = 20000 + Math.floor(Math.random() * 2000);
const base = `http://127.0.0.1:${port}`;

let dir;
let child;
let workspace;
let serverLog = "";

// A stand-in for Pi: it writes the two files the real agent writes, in its cwd (the
// per-run directory), and reports on stdout. It records the prompt it was handed, so
// the test can assert the author/correct instruction the server chose, and the proxy
// it was given, because the proxy is enforcement rather than instruction.
const STUB_PI = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const prompt = process.argv.at(-1) || "";
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : "";
};
fs.writeFileSync("prompt.txt", prompt);
fs.writeFileSync("args.txt", process.argv.slice(2).join(" "));
fs.writeFileSync("env.log", process.env.HTTPS_PROXY || "none");
// Every invocation, in order: the session and model the server chose, and the prompt it
// built. prompt.txt holds only the last call, so a turn made of two calls is read here.
fs.appendFileSync(
  "calls.log",
  JSON.stringify({ session: arg("--session-id"), model: arg("--model"), prompt }) + "\\n"
);
// A turn that takes measurable time, for the concurrency test: two sessions must overlap,
// and two turns of one session must not.
if (prompt.includes("SLEEP_PROBE")) {
  require("node:child_process").execSync("sleep 0.4");
}
// A turn that never ends: the server's deadline must kill it and answer before the caller's
// own timeout does, naming the deadline rather than "the connection was aborted".
if (prompt.includes("DEADLINE_PROBE")) {
  require("node:child_process").execSync("sleep 5");
  process.exit(0);
}
// The scrape the turn made, as Pi records it: the call carries the URL, the result the text
// the model received. The server derives sources.json from this pair, not from the model.
if (!prompt.includes("NO_SCRAPE")) {
  const sessionDir = arg("--session-dir");
  const sessionId = arg("--session-id");
  fs.mkdirSync(sessionDir, { recursive: true });
  const page = "# Probe docs\\n\\n\\u0060\\u0060\\u0060bash\\nhelm upgrade --install probe ./chart\\n\\u0060\\u0060\\u0060\\n";
  fs.appendFileSync(
    path.join(sessionDir, "2026-01-01T00-00-00-000Z_" + sessionId + ".jsonl"),
    [
      JSON.stringify({ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: "call_probe", name: "mcp__firecrawl__firecrawl_scrape", arguments: { url: "https://raw.githubusercontent.com/o/r/main/README.md" } }] } }),
      JSON.stringify({ type: "message", message: { role: "toolResult", toolCallId: "call_probe", toolName: "mcp__firecrawl__firecrawl_scrape", content: [{ type: "text", text: page }], isError: false } }),
    ].join("\\n") + "\\n"
  );
}
// A review or an edit answers in its response and writes nothing; only a drafting turn
// authors the files. This is what makes the test read the server's own handling of a
// review rather than a stub's copy of it.
if (prompt.includes("You review one long-form technical blog draft.")) {
  process.stdout.write("<output>true</output><explanation>the probe passed</explanation>");
  process.exit(0);
}
if (prompt.includes("You audit one article draft")) {
  // The audit answers the review's verdict plus findings, and it runs with tools: the stub
  // records whether tools were offered through args.txt, asserted by the test. AUDIT_PASS is
  // the cheerfully wrong auditor the server must overrule when the gate found a block.
  if (prompt.includes("AUDIT_PASS")) {
    process.stdout.write("<output>true</output><explanation>everything traces to a page</explanation><findings>none</findings>");
    process.exit(0);
  }
  process.stdout.write(
    "<output>false</output><explanation>the intro names a schedule no page carries</explanation>" +
      "<findings>1. close: my-first-agent-heartbeat is on no scraped page — cut it</findings>"
  );
  process.exit(0);
}
if (prompt.includes("You are a writing assistant for creating LinkedIn posts.")) {
  // The classification the lane asks for when the brief carries the eligibility list: the
  // marker in the extra rules names the id, so a test can pin a valid, a missing or an
  // off-list answer without a model.
  const tag = prompt.includes("PROBE_HOOK_CONTRARIAN")
    ? "\\n<hook>CONTRARIAN</hook>"
    : prompt.includes("PROBE_HOOK_TRADE_OFF")
      ? "\\n<hook>TRADE_OFF</hook>"
      : prompt.includes("PROBE_HOOK_BOGUS")
        ? "\\n<hook>WAR_STORY</hook>"
        : "";
  // The form choice is written beside the hook, from the argument the stub was handed.
  const formTag = prompt.includes("PROBE_FORM_STORY") ? "\\n<form>STORY</form>" : "";
  // The take is a claim, not the post: the server strips it from the body and stores it.
  const takeTag = prompt.includes("PROBE_POST_TAKE")
    ? "\\n<take>PROBE_TAKE_CLAIM  OF_THE_POST</take>"
    : "";
  process.stdout.write("<output>PROBE_POST_BODY\\n\\nSource here: SOME_URL\\n\\n#Probe</output>" + tag + formTag + takeTag);
  process.exit(0);
}
if (prompt.includes("You read one LinkedIn post cold.")) {
  // The blind recall. PROBE_RECALL_DOUBTS makes it answer a claim the take does not, so the
  // review stub can fail the post as a reader failure rather than a formatting one.
  process.stdout.write(
    prompt.includes("PROBE_RECALL_DOUBTS")
      ? "PROBE_RECALL_CONTRADICTS_TAKE: it argues the queue is not the problem"
      : "PROBE_POST_RECALL: it argues the probe is the point"
  );
  process.exit(0);
}
if (prompt.includes("You review a LinkedIn post for formatting, tone and compliance.")) {
  // The gate's own verdict: the caller maps these two tags into its retry switch, so a
  // rejection has to carry the explanation the next attempt receives.
  if (prompt.includes("PROBE_RECALL_CONTRADICTS_TAKE")) {
    process.stdout.write("<output>false</output><explanation>the recall states a claim the take does not</explanation>");
    process.exit(0);
  }
  if (prompt.includes("PROBE_REJECT_POST")) {
    process.stdout.write("<output>false</output><explanation>PROBE_POST_REASON: the hook is missing</explanation>");
    process.exit(0);
  }
  process.stdout.write("<output>true</output><explanation>the post passed</explanation>");
  process.exit(0);
}
if (prompt.includes("You read one article draft cold.")) {
  // The article reader's blind turn; it writes nothing. PROBE_READER_CRASH is a turn that
  // cannot answer at all, which the pass must record without stopping the other aspects.
  if (prompt.includes("PROBE_READER_CRASH")) process.exit(1);
  process.stdout.write("PROBE_ARTICLE_RECALL: the draft is about the probe");
  process.exit(0);
}
if (prompt.includes("You compare one cold reader's recall with what the draft meant to say.")) {
  // The comparison is the aspect's answer; the recall it was handed is in the prompt. An
  // answer with no findings block is readable prose the server records as no findings.
  process.stdout.write(
    prompt.includes("PROBE_READER_UNREADABLE")
      ? "I could not compare the draft."
      : "<findings>1. opening: PROBE_READER - say what the probe adds</findings>"
  );
  process.exit(0);
}
if (prompt.includes("You review one article draft")) {
  const aspect = (prompt.match(/for (clarity|flow|structure) only/) || [])[1] || "aspect";
  process.stdout.write("<findings>1. opening: PROBE_" + aspect.toUpperCase() + " - tighten it</findings>");
  process.exit(0);
}
// The outline turn answers only inside its block, and the server parses it: an answer the form
// rejects is data with a reason, not a failed turn.
if (prompt.includes("You plan one article")) {
  if (prompt.includes("OUTLINE_UNPARSABLE")) {
    process.stdout.write("I could not plan this article.");
    process.exit(0);
  }
  process.stdout.write(
    "<outline>\\n" +
      "Option 1\\nshape: Getting started\\noutcome: the reader has installed the probe\\nsections:\\n" +
      "1. What to prepare — name the cluster and the CLI before anything runs [prose]\\n" +
      "2. The smallest install — run it and show what success looks like [code]\\n" +
      "3. Where it breaks — the trap that stops this walk-through [prose]\\n" +
      "Option 2\\nshape: Introduction to a thing\\noutcome: the reader knows why the probe exists\\nsections:\\n" +
      "1. The problem — what the reader does today [prose]\\n" +
      "2. The probe — what it changes [prose]\\n" +
      "3. The boundary — when it is the wrong choice [prose]\\n" +
      "</outline>"
  );
  process.exit(0);
}
if (prompt.includes("You edit one article draft")) {
  // One block the page carries and one it does not: the edit rewrote the article, so the
  // ledger must be re-derived against this text.
  const fence = "\\u0060\\u0060\\u0060";
  process.stdout.write(
    "<article># Probe edited\\n\\nEdited body with PROBE_EDIT.\\n\\n" +
      fence + "bash\\nhelm upgrade --install probe ./chart\\n" + fence +
      "\\n\\n" + fence + "bash\\nkubectl patch agent probe --type=merge -p '{}'\\n" + fence + "</article>"
  );
  process.exit(0);
}
// A drafting turn that answers in text and writes nothing: the server must adopt the block it
// answered with, and must not read the previous attempt's ledger as this run's.
if (prompt.includes("STALE_ARTIFACTS")) {
  process.stdout.write("<article># Adopted title\\n\\nAdopted body, no files written.</article>");
  process.exit(0);
}
// A drafting turn that writes nothing and answers with no block has produced no draft.
if (prompt.includes("NO_WRITE")) {
  process.stdout.write("I could not finish the article.");
  process.exit(0);
}
// A turn can answer with the article itself, unwrapped: the server adopts it rather than
// failing a run whose draft is right there in the response.
if (prompt.includes("PLAIN_ANSWER")) {
  process.stdout.write("# Plain draft\\n\\n" + "A sentence of the body that the reader follows. ".repeat(20));
  process.exit(0);
}
// A quoted manifest, as the real turn would write it after reading the page.
fs.writeFileSync("article.md", "# Probe\\n\\n## Install\\n\\n" + "\\u0060\\u0060\\u0060bash\\nhelm upgrade --install probe ./chart\\n\\u0060\\u0060\\u0060\\n");
// A second fence with no entry: the caller reports this as UNQUOTED, and the server names it
// in the answer so the mismatch is visible without the caller's gate.
if (prompt.includes("UNQUOTED_PROBE")) {
  fs.appendFileSync("article.md", "\\n\\u0060\\u0060\\u0060bash\\nkubectl apply -f - <<EOF\\nEOF\\n\\u0060\\u0060\\u0060\\n");
}
// A tool that connects to a host off the list must be refused by the proxy itself, so
// the turn records the reply it got.
if (prompt.includes("PROXY_PROBE")) {
  const net = require("node:net");
  const proxy = new URL(process.env.HTTPS_PROXY || "http://127.0.0.1:1");
  // A declared host is not a licence for a private address: the probe names one to prove
  // the proxy applies the same address policy as the server's own ledger fetch.
  const target = prompt.includes("PROXY_PROBE_PRIVATE")
    ? "127.0.0.1:443"
    : prompt.includes("PROXY_PROBE_PORT")
      ? "github.com:80"
      : "blocked.example:443";
  const socket = net.connect(Number(proxy.port), proxy.hostname, () => {
    socket.write("CONNECT " + target + " HTTP/1.1\\r\\nHost: " + target + "\\r\\n\\r\\n");
  });
  socket.on("data", (d) => {
    fs.writeFileSync("proxy.log", String(d).split("\\n")[0]);
    socket.destroy();
    process.exit(0);
  });
  socket.on("error", (e) => {
    fs.writeFileSync("proxy.log", "ERROR " + e.message);
    process.exit(4);
  });
}
process.stdout.write("drafted the probe article");
`;

async function waitForHealth(timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/healthz`);
      if (res.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`session server did not become healthy: ${serverLog}`);
}

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "pi-writer-test-"));
  const bin = join(dir, "bin");
  workspace = join(dir, "workspace");
  const home = join(dir, "home");
  await mkdir(bin, { recursive: true });
  await mkdir(home, { recursive: true });
  const stub = join(bin, "pi");
  await writeFile(stub, STUB_PI);
  await chmod(stub, 0o755);
  child = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      HOME: home,
      PATH: `${bin}:${process.env.PATH}`,
      SYMPOZIUM_WORKSPACE: workspace,
      SYMPOZIUM_SESSION_PORT: String(port),
      PI_WRITER_PROMPT_DIR: promptsDir,
      SYMPOZIUM_GITHUB_MCP_URL: "http://github.invalid/mcp",
      SYMPOZIUM_FIRECRAWL_MCP_URL: "http://firecrawl.invalid/mcp",
      SYMPOZIUM_HARNESS_CONTRACT_VERSION: "v1alpha2",
      MODEL_NAME: "stub",
      MODEL_BASE_URL: "http://127.0.0.1:9/v1",
      OPENAI_API_KEY: "test-key",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => {
    serverLog += chunk.toString();
  });
  child.stderr.on("data", (chunk) => {
    serverLog += chunk.toString();
  });
  await waitForHealth();
});

after(async () => {
  child?.kill("SIGTERM");
  await rm(dir, { recursive: true, force: true });
});

const turn = (body) =>
  fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

// One entry per Pi invocation: the session, the model and the prompt the server built.
// prompt.txt holds the last call only, so a task made of two calls is read from here.
async function readCalls(workspaceRoot, sessionId) {
  const text = await readFile(join(workspaceRoot, "runs", sessionId, "calls.log"), "utf8");
  return text
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

test("a fence with no ledger entry is named in the answer", async () => {
  const res = await turn({
    messages: [{ role: "user", content: "UNQUOTED_PROBE write about installing the release" }],
    session_id: "article-unquoted",
    source_hosts: ["github.com"],
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  // The fence the page carries is ledgered; the appended one is on no scraped page, which
  // is the caller's UNQUOTED failure. The server never invents an entry for it.
  assert.equal(body.article.quoted, 1);
  assert.ok(
    body.article.unquoted.some((block) => block.startsWith("kubectl apply -f - <<EOF")),
    JSON.stringify(body.article.unquoted)
  );
});

test("a draft that answers without writing files has its answer adopted", async () => {
  const res = await turn({
    messages: [{ role: "user", content: "STALE_ARTIFACTS write about the release" }],
    session_id: "article-stale",
    source_hosts: ["github.com"],
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.article.title, "Adopted title");
  assert.match(body.article.text, /^Adopted body/);
  // The adopted answer is the draft of record. It fences nothing, so the derived ledger is
  // empty rather than the previous attempt's.
  assert.equal(body.article.sources, 0);
  assert.deepEqual(body.article.unquoted, []);
  const stored = await fetch(`${base}/artifacts/article-stale/article.md`);
  assert.match(await stored.text(), /Adopted body/);
});

test("a draft that writes nothing and answers no block fails by name", async () => {
  const res = await turn({
    messages: [{ role: "user", content: "NO_WRITE write about the release" }],
    session_id: "article-nowrite",
    source_hosts: ["github.com"],
  });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.match(body.error.message, /answered without writing article\.md/);
});

test("a turn that answers the article unwrapped is adopted instead of failing the run", async () => {
  const res = await turn({
    messages: [{ role: "user", content: "PLAIN_ANSWER write about the release" }],
    session_id: "article-plain",
    source_hosts: ["github.com"],
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.article.title, "Plain draft");
  assert.match(body.article.text, /^A sentence of the body/);
  const stored = await readFile(join(workspace, "runs", "article-plain", "article.md"), "utf8");
  assert.match(stored, /^# Plain draft\n\nA sentence of the body/);
});

test("a turn drafts both files and the server derives the ledger from its transcript", async () => {
  const res = await turn({
    messages: [{ role: "user", content: "write about installing the release" }],
    session_id: "article-1",
    source_hosts: ["github.com"],
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.article.name, "article.md");
  assert.equal(body.article.ledger, "sources.json");
  // The ledger is derived from the scrape the turn made, not from any file the model
  // wrote: one fence, one page, one entry.
  assert.equal(body.article.sources, 1);
  assert.equal(body.article.quoted, 1);
  assert.deepEqual(body.article.unquoted, []);
  assert.equal(body.article.error, "");

  const article = await fetch(`${base}/artifacts/article-1/article.md`);
  assert.equal(article.status, 200);
  assert.equal(article.headers.get("content-type"), "text/markdown; charset=utf-8");
  const written = await article.text();
  assert.ok(written.startsWith("# Probe"), written);

  const ledger = await fetch(`${base}/artifacts/article-1/sources.json`);
  assert.equal(ledger.status, 200);
  assert.equal(ledger.headers.get("content-type"), "application/json; charset=utf-8");
  const derived = JSON.parse(await ledger.text());
  assert.equal(derived.sources.length, 1);
  assert.equal(derived.sources[0].url, "https://raw.githubusercontent.com/o/r/main/README.md");
});

test("a brief is rendered from the adapter's own prompt files", async () => {
  // The caller sends the entry's fields, never the prompt: n8n has no article prompt left
  // to render. This turn proves each field reaches the brief and that the shapes and the
  // audience levels came from this image's files rather than from the request.
  const res = await turn({
    session_id: "article-brief",
    source_hosts: ["github.com"],
    brief: {
      topic: "PROBE_TOPIC",
      description: "PROBE_DESCRIPTION",
      url: "https://github.com/datahub-local/datahub-local-ai",
      max_words: 900,
      asset_types: "image_wide,svg_wide",
      audience: "LOW",
      extra_prompt: "PROBE_EXTRA",
      content: "PROBE_CONTENT",
      feedback: "PROBE_FEEDBACK",
      previous_draft: "PROBE_PREVIOUS",
      outline: "PROBE_OUTLINE_INDEX",
    },
  });
  assert.equal(res.status, 200);
  const prompt = await readFile(join(workspace, "runs", "article-brief", "prompt.txt"), "utf8");
  for (const value of [
    "PROBE_TOPIC",
    "PROBE_DESCRIPTION",
    "PROBE_EXTRA",
    "PROBE_CONTENT",
    "PROBE_FEEDBACK",
    "PROBE_PREVIOUS",
    "PROBE_OUTLINE_INDEX",
    "900",
    "image_wide,svg_wide",
    "## One spine",
    "## LOW",
  ]) {
    assert.ok(prompt.includes(value), `${value} did not reach the prompt`);
  }
  assert.ok(!/\{\{\s*TOPIC\s*\}\}/.test(prompt), "a placeholder was left unrendered");
});

test("the artifact route serves only the two names the turn writes", async () => {
  for (const name of ["prompt.txt", "env.log", "..%2Fsources.json"]) {
    const res = await fetch(`${base}/artifacts/article-1/${name}`);
    assert.equal(res.status, 404, `${name} was served`);
  }
  assert.equal((await fetch(`${base}/artifacts/..%2F..%2Fetc/article.md`)).status, 404);
});

test("a turn that scraped nothing has no evidence and says so", async () => {
  const res = await turn({
    messages: [{ role: "user", content: "NO_SCRAPE write about the release" }],
    session_id: "article-no-scrape",
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.article.sources, 0);
  assert.match(body.article.error, /scraped no page/);
  assert.deepEqual(body.article.unquoted, ["helm upgrade --install probe ./chart"]);
});

test("a retry is a correction of the directory, not a fresh authoring turn", async () => {
  await turn({
    messages: [{ role: "user", content: "tighten the install section" }],
    session_id: "article-1",
    attempt: 2,
  });
  const prompt = await readFile(join(workspace, "runs", "article-1", "prompt.txt"), "utf8");
  assert.ok(prompt.includes("in place"), "the correction instruction is missing");
  assert.ok(prompt.includes("Working directory:"), prompt);
});

test("Pi starts with the catalog client and the model is handed its read tools", async () => {
  // Tools are the job; discovery is not. `--no-extensions` would take the built-in MCP
  // client with it, so the flag is paired with `-e builtin:mcp`, and the servers Pi reads
  // are the image's own config rather than anything a caller sends.
  const mcp = JSON.parse(await readFile(join(dir, "home", ".pi/agent/mcp.json"), "utf8"));
  assert.deepEqual(Object.keys(mcp.mcpServers).sort(), ["firecrawl", "github"]);
  assert.equal(mcp.mcpServers.github.url, "http://github.invalid/mcp");
  assert.equal(mcp.mcpServers.github.exposure, "hidden");
  assert.equal(mcp.mcpServers.github.toolExposure.search_code, "direct");
  assert.equal(mcp.mcpServers.firecrawl.url, "http://firecrawl.invalid/mcp");
  const res = await turn({
    messages: [{ role: "user", content: "write about the release" }],
    session_id: "article-mcp",
  });
  assert.equal(res.status, 200);
  const args = await readFile(join(workspace, "runs", "article-mcp", "args.txt"), "utf8");
  assert.ok(args.includes("-e builtin:mcp"), `Pi was run without the MCP client: ${args}`);
});

test("the turn's tools see the proxy, and it is unset when the turn returns", async () => {
  await turn({
    messages: [{ role: "user", content: "write about the release" }],
    session_id: "article-4",
  });
  const env = await readFile(join(workspace, "runs", "article-4", "env.log"), "utf8");
  assert.match(env, /^http:\/\/127\.0\.0\.1:8081$/);
});

test("a host off the list is refused through the proxy and the refusal is logged", async () => {
  const res = await turn({
    messages: [{ role: "user", content: "PROXY_PROBE install the release" }],
    session_id: "article-proxy",
    source_hosts: ["github.com"],
  });
  assert.equal(res.status, 200);
  const reply = await readFile(join(workspace, "runs", "article-proxy", "proxy.log"), "utf8");
  assert.match(reply, /403/, `the proxy answered ${reply}`);
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline && !/refused blocked\.example/.test(serverLog)) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.match(
    serverLog,
    /refused blocked\.example through the source proxy: host blocked\.example is not a declared source host/
  );
});

test("a declared private host is refused through the proxy too", async () => {
  // The spec's scenario is "no bytes from that host reach the session", so declaring
  // 127.0.0.1 in source_hosts must not turn the proxy into a loopback hole.
  const res = await turn({
    messages: [{ role: "user", content: "PROXY_PROBE_PRIVATE install the release" }],
    session_id: "article-proxy-private",
    source_hosts: ["127.0.0.1"],
  });
  assert.equal(res.status, 200);
  const reply = await readFile(join(workspace, "runs", "article-proxy-private", "proxy.log"), "utf8");
  assert.match(reply, /403/, `the proxy answered ${reply}`);
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline && !/refused 127\.0\.0\.1/.test(serverLog)) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.match(
    serverLog,
    /refused 127\.0\.0\.1 through the source proxy: host 127\.0\.0\.1 is private or loopback/
  );
});

test("the proxy refuses a port other than 443", async () => {
  // The instruction says https on 443, and the server's own ledger fetch enforces it. A
  // proxy that forwarded plain http or another port would be a wider gate than the check
  // the ledger is verified against.
  const res = await turn({
    messages: [{ role: "user", content: "PROXY_PROBE_PORT install the release" }],
    session_id: "article-proxy-port",
    source_hosts: ["github.com"],
  });
  assert.equal(res.status, 200);
  const reply = await readFile(join(workspace, "runs", "article-proxy-port", "proxy.log"), "utf8");
  assert.match(reply, /403/, `the proxy answered ${reply}`);
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline && !/refused github\.com/.test(serverLog)) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.match(
    serverLog,
    /refused github\.com through the source proxy: port 80 is not 443/
  );
});

test("a streamed turn frames the answer and still ends with the done marker", async () => {
  const res = await turn({
    messages: [{ role: "user", content: "write about the release" }],
    session_id: "article-stream",
    stream: true,
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/event-stream/);
  const text = await res.text();
  assert.match(text, /"delta":\{"content":"drafted the probe article"\}/);
  assert.ok(text.trimEnd().endsWith("data: [DONE]"));
});

test("an audit turn runs with tools and returns the verdict plus findings", async () => {
  const res = await turn({
    task: "audit",
    session_id: "article-audit",
    brief: { topic: "Probe", audience: "LOW", max_words: 900, asset_types: "image_wide" },
    article: { title: "Probe", text: "## Install\n\nUse it." },
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.review.pass, false);
  assert.match(body.review.explanation, /schedule no page carries/);
  assert.match(body.review.explanation, /my-first-agent-heartbeat/, "the findings reach the retry as feedback");
  assert.equal(body.findings.length, 1);
  assert.equal(body.findings[0].aspect, "audit");
  assert.match(body.findings[0].text, /cut it/);
  // Tools are the point of this turn: the audit reads the artifacts and the transcript itself.
  const args = await readFile(join(workspace, "runs", "article-audit", "args.txt"), "utf8");
  assert.ok(!args.includes("--no-tools"), args);
});

test("an audit cannot pass a draft the gate rejects, and the prompt carries the block and the pages", async () => {
  // A draft first, because the audit's evidence is the writer's own session: the transcript it
  // is told to grep and the pages it may name are that session's.
  const draft = await turn({
    session_id: "article-audit-gate",
    source_hosts: ["raw.githubusercontent.com"],
    messages: [{ role: "user", content: "UNQUOTED_PROBE write the probe article" }],
  });
  assert.equal(draft.status, 200);
  const res = await turn({
    task: "audit",
    session_id: "article-audit-gate",
    source_hosts: ["raw.githubusercontent.com"],
    brief: { topic: "Probe", audience: "LOW", max_words: 900, asset_types: "image_wide", extra_prompt: "AUDIT_PASS" },
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  // The stub auditor says the draft is fine; the gate found a block no page carries, and the
  // count is code's, so the audit cannot wave it through.
  assert.equal(body.review.pass, false);
  const prompt = await readFile(join(workspace, "runs", "article-audit-gate", "prompt.txt"), "utf8");
  // The auditor argues with a list, not a guess: the block's own text and the pages already read.
  assert.match(prompt, /kubectl apply -f - <<EOF/);
  assert.match(prompt, /raw\.githubusercontent\.com\/o\/r\/main\/README\.md/);
  // Its evidence is the transcript, and the path the prompt names is the session's own file.
  assert.match(prompt, /_article-audit-gate\.jsonl/);
});

test("a review turn returns a structured verdict and leaves the draft alone", async () => {
  const res = await turn({
    task: "review",
    session_id: "article-review",
    brief: { topic: "Probe", audience: "LOW", max_words: 900, asset_types: "image_wide" },
    article: { title: "Probe", text: "## Install\n\nUse it." },
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.task, "review");
  assert.equal(body.review.pass, true);
  assert.equal(body.review.explanation, "the probe passed");
  // The draft is the caller's, not the stub's, and the review did not rewrite it.
  assert.equal(body.article.title, "Probe");
  assert.equal(body.article.text, "## Install\n\nUse it.");
  const written = await readFile(join(workspace, "runs", "article-review", "article.md"), "utf8");
  assert.equal(written, "# Probe\n\n## Install\n\nUse it.\n");
  const args = await readFile(join(workspace, "runs", "article-review", "args.txt"), "utf8");
  assert.match(args, /--no-tools/);
});

test("the aspect pass answers one findings block per aspect", async () => {
  const res = await turn({
    task: "aspects",
    session_id: "article-aspects",
    brief: {
      topic: "PROBE_TOPIC",
      description: "PROBE_DESCRIPTION",
      audience: "LOW",
      role: "solutions architect",
      max_words: 900,
      asset_types: "image_wide",
      feedback: "PROBE_FEEDBACK",
    },
    article: { title: "Probe", text: "## Install\n\nUse it." },
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.findings.length, 4);
  assert.deepEqual(body.findings.map((finding) => finding.aspect).sort(), ["clarity", "flow", "reader", "structure"]);
  for (const finding of body.findings) {
    assert.equal(finding.count, 1);
    assert.match(finding.text, new RegExp(`PROBE_${finding.aspect.toUpperCase()}`));
    assert.equal(finding.error, "");
  }

  // The reader is two turns of its own: the registry's order puts them after the other three.
  const calls = await readCalls(workspace, "article-aspects");
  assert.equal(calls.length, 5);
  for (const call of calls.slice(0, 3)) assert.equal(call.session, "article-aspects");
  const recall = calls[3];
  const comparison = calls[4];
  assert.match(recall.session, /^article-aspects-reader-[a-f0-9]{8}$/);
  assert.equal(comparison.session, recall.session);
  // The recall is blind: the draft and the level, never the entry's topic, description or
  // the person's feedback. The comparison receives all three, and the recall itself.
  assert.ok(recall.prompt.includes("## Install"), "the recall did not receive the draft");
  assert.ok(recall.prompt.includes("solutions architect"), "the recall did not receive the role");
  for (const absent of ["PROBE_TOPIC", "PROBE_DESCRIPTION", "PROBE_FEEDBACK"]) {
    assert.ok(!recall.prompt.includes(absent), `the recall carries ${absent}`);
  }
  assert.ok(comparison.prompt.includes("PROBE_ARTICLE_RECALL"), "the comparison did not receive the recall");
  for (const present of ["PROBE_TOPIC", "PROBE_DESCRIPTION", "PROBE_FEEDBACK", "solutions architect"]) {
    assert.ok(comparison.prompt.includes(present), `the comparison did not receive ${present}`);
  }
  for (const call of [recall, comparison]) {
    assert.ok(!/\{\{\s*[A-Z_]+\s*\}\}/.test(call.prompt), "a reader placeholder was left unrendered");
  }
});

test("a reader answer that cannot be read adds no findings and the other aspects still run", async () => {
  const brief = { topic: "Probe", audience: "LOW", max_words: 900 };
  const others = (body) =>
    body.findings.filter((finding) => finding.aspect !== "reader").map((finding) => finding.count);

  const unreadable = await turn({
    task: "aspects",
    session_id: "article-reader-unreadable",
    brief,
    article: { title: "Probe", text: "## Install\n\nPROBE_READER_UNREADABLE Use it." },
  });
  assert.equal(unreadable.status, 200);
  const prose = await unreadable.json();
  const reader = prose.findings.find((finding) => finding.aspect === "reader");
  // Prose with no findings block is no findings, not a pass and not a failed pass.
  assert.deepEqual({ text: reader.text, count: reader.count, error: reader.error }, { text: "", count: 0, error: "" });
  assert.deepEqual(others(prose), [1, 1, 1]);

  const crashed = await turn({
    task: "aspects",
    session_id: "article-reader-crashed",
    brief,
    article: { title: "Probe", text: "## Install\n\nPROBE_READER_CRASH Use it." },
  });
  assert.equal(crashed.status, 200);
  const failed = await crashed.json();
  const broken = failed.findings.find((finding) => finding.aspect === "reader");
  // A reader turn that cannot answer is recorded with its cause, and the pass continues.
  assert.equal(broken.count, 0);
  assert.match(broken.error, /Pi exited 1/);
  assert.deepEqual(others(failed), [1, 1, 1]);
});

test("an outline turn plans in the same session, with no tools and no artifact", async () => {
  const res = await turn({
    task: "outline",
    session_id: "article-outline",
    brief: {
      topic: "PROBE_OUTLINE_TOPIC",
      description: "PROBE_OUTLINE_DESCRIPTION",
      url: "https://github.com/datahub-local/datahub-local-ai",
      content: "PROBE_OUTLINE_SEED",
      audience: "LOW",
      extra_prompt: "PROBE_OUTLINE_EXTRA",
      max_words: 900,
      asset_types: "image_wide",
    },
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.task, "outline");
  assert.equal(body.outline.error, "");
  assert.equal(body.outline.options.length, 2);
  assert.equal(body.outline.options[0].shape, "Getting started");
  assert.deepEqual(body.outline.options[0].sections[0], {
    name: "What to prepare",
    job: "name the cluster and the CLI before anything runs",
    form: "prose",
  });
  assert.equal(body.outline.options[0].sections[1].form, "code", "the plan's form reaches the caller");
  // The plan precedes the draft, so the answer carries no article artifact.
  assert.equal(body.article, undefined);

  const prompt = await readFile(join(workspace, "runs", "article-outline", "prompt.txt"), "utf8");
  for (const value of [
    "PROBE_OUTLINE_TOPIC",
    "PROBE_OUTLINE_DESCRIPTION",
    "PROBE_OUTLINE_SEED",
    "PROBE_OUTLINE_EXTRA",
    "## One spine",
    "## LOW",
  ]) {
    assert.ok(prompt.includes(value), `${value} did not reach the outline prompt`);
  }
  assert.ok(!/\{\{\s*[A-Z_]+\s*\}\}/.test(prompt), "an outline placeholder was left unrendered");
  const args = await readFile(join(workspace, "runs", "article-outline", "args.txt"), "utf8");
  assert.match(args, /--no-tools/);
  await assert.rejects(readFile(join(workspace, "runs", "article-outline", "article.md"), "utf8"));
});

test("an outline that does not follow the block is data with a reason, not a failed turn", async () => {
  const res = await turn({
    task: "outline",
    session_id: "article-outline-bad",
    brief: {
      topic: "Probe",
      audience: "LOW",
      max_words: 900,
      asset_types: "image_wide",
      extra_prompt: "OUTLINE_UNPARSABLE",
    },
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.outline.options, []);
  assert.match(body.outline.error, /<outline>/);
});

test("an unknown task is still refused by name", async () => {
  const res = await turn({
    task: "outliner",
    session_id: "article-unknown-task",
    brief: { topic: "Probe" },
  });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error.message, /unknown task outliner/);
});

test("a review of a session with a draft reads it when the request carries none", async () => {
  // The creator sends the parsed draft, but a resumed round may name only the session.
  // The server then reviews the session's own article rather than an empty one.
  await turn({
    messages: [{ role: "user", content: "write about installing the release" }],
    session_id: "article-review-stored",
  });
  const res = await turn({
    task: "review",
    session_id: "article-review-stored",
    brief: { topic: "Probe", audience: "LOW", max_words: 900 },
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.review.pass, true);
  assert.match(body.article.text, /helm upgrade --install probe/);
  const prompt = await readFile(join(workspace, "runs", "article-review-stored", "prompt.txt"), "utf8");
  assert.match(prompt, /helm upgrade --install probe/);
});

test("a review without a budget fails by name instead of rejecting every draft", async () => {
  const res = await turn({
    task: "review",
    session_id: "article-review-nobudget",
    brief: { topic: "Probe" },
    article: { title: "Probe", text: "## Install\n\nUse it." },
  });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.match(body.error.message, /brief\.max_words/);
});

test("an improve turn writes the edited article the model returned", async () => {
  const res = await turn({
    task: "improve",
    session_id: "article-improve",
    brief: {
      topic: "Probe",
      audience: "LOW",
      max_words: 900,
      asset_types: "image_wide",
      feedback: "PROBE_HUMAN_FEEDBACK",
      outline: "PROBE_APPROVED_OUTLINE",
    },
    article: { title: "Probe", text: "## Install\n\nUse it." },
    findings: "PROBE_FINDINGS: tighten the opening",
    source_hosts: ["github.com"],
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.task, "improve");
  assert.equal(body.article.title, "Probe edited");
  assert.match(body.article.text, /^Edited body with PROBE_EDIT\./);
  const written = await readFile(join(workspace, "runs", "article-improve", "article.md"), "utf8");
  assert.match(written, /^# Probe edited\n\nEdited body with PROBE_EDIT\./);
  // The edit rewrote the article, so the ledger describes the new text: the block the page
  // carries is recorded and the block the edit invented is named.
  assert.equal(body.article.sources, 1);
  assert.equal(body.article.quoted, 1);
  assert.equal(body.article.unquoted.length, 1);
  assert.match(body.article.unquoted[0], /^kubectl patch agent probe/);
  // The owner's feedback and the merged findings reach the turn, which is the issue's
  // headline case: a rejection re-enters the writer with what the person said.
  const prompt = await readFile(join(workspace, "runs", "article-improve", "prompt.txt"), "utf8");
  assert.match(prompt, /PROBE_HUMAN_FEEDBACK/);
  assert.match(prompt, /PROBE_FINDINGS: tighten the opening/);
  assert.match(prompt, /PROBE_APPROVED_OUTLINE/, "the improve turn writes to the approved outline too");
  assert.match(prompt, /hosts `github\.com`/, "the edit names the hosts it may fetch to quote a block");
  // An edit that must quote a page has to be able to read it, so tools stay on.
  const args = await readFile(join(workspace, "runs", "article-improve", "args.txt"), "utf8");
  assert.ok(!args.includes("--no-tools"), args);
});

test("two rows run at once while one row's turns stay in order", async () => {
  // The lane picks one row per execution and two executions can overlap. The adapter used to
  // serialize every session, so the second row's draft waited out the first row's twenty-minute
  // turn and died at the caller's timeout. Different sessions are different files, so they run.
  const started = Date.now();
  const [a, b] = await Promise.all([
    turn({ session_id: "article-parallel-a", source_hosts: ["github.com"], messages: [{ role: "user", content: "SLEEP_PROBE write run A" }] }),
    turn({ session_id: "article-parallel-b", source_hosts: ["github.com"], messages: [{ role: "user", content: "SLEEP_PROBE write run B" }] }),
  ]);
  const elapsed = Date.now() - started;
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.ok(elapsed < 700, `two sessions took ${elapsed}ms; one must not wait for the other`);

  // The same session is still one turn at a time: Pi's transcript is a shared file, and two
  // turns writing it at once interleave.
  const again = Date.now();
  await Promise.all([
    turn({ session_id: "article-parallel-a", source_hosts: ["github.com"], messages: [{ role: "user", content: "SLEEP_PROBE second A1" }] }),
    turn({ session_id: "article-parallel-a", source_hosts: ["github.com"], messages: [{ role: "user", content: "SLEEP_PROBE second A2" }] }),
  ]);
  const serial = Date.now() - again;
  assert.ok(serial >= 700, `one session's two turns took ${serial}ms; they must not overlap`);
});

test("a review of a session with no draft fails by name", async () => {
  const res = await turn({
    task: "review",
    session_id: "article-empty",
    brief: { topic: "Probe", max_words: 900 },
  });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.match(body.error.message, /carries no article/);
});

test("the server refuses to start when the aspect registry is unusable", async () => {
  // Every prompt is present except the registry, so the only reason to refuse is the one
  // this test names.
  const prompts = join(dir, "registryless-prompts");
  await mkdir(prompts, { recursive: true });
  for (const name of await readdir(promptsDir)) {
    if (name === "article_aspects.json") continue;
    await copyFile(join(promptsDir, name), join(prompts, name));
  }
  const refused = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      HOME: join(dir, "home"),
      SYMPOZIUM_WORKSPACE: join(dir, "refused-workspace"),
      SYMPOZIUM_SESSION_PORT: String(port + 1),
      PI_WRITER_PROXY_PORT: String(port + 2),
      PI_WRITER_PROMPT_DIR: prompts,
      SYMPOZIUM_HARNESS_CONTRACT_VERSION: "v1alpha2",
      MODEL_NAME: "stub",
      MODEL_BASE_URL: "http://127.0.0.1:9/v1",
      OPENAI_API_KEY: "test-key",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  refused.stdout.on("data", (chunk) => {
    output += chunk.toString();
  });
  refused.stderr.on("data", (chunk) => {
    output += chunk.toString();
  });
  const code = await new Promise((resolve) => refused.on("close", resolve));
  assert.notEqual(code, 0);
  assert.match(output, /article_aspects\.json is unusable/);
});

// ---------------------------------------------------------------------------
// The post lane. Same session server, no tools, no artifacts: the answer is the post.

const postBrief = {
  content: "PROBE_POST_CONTENT",
  url: "https://example.com/probe-post",
  post_type: "LinkedIn Post",
  min_words: 150,
  max_words: 300,
  extra_prompt: "PROBE_POST_EXTRA",
  feedback: "PROBE_POST_FEEDBACK",
  previous_post: "",
  hook: "TRADE_OFF",
  hook_opening: "open by framing the trade-off most people ignore",
};

test("a post draft is one writer turn and answers in the block the caller parses", async () => {
  const res = await turn({
    lane: "post",
    task: "draft",
    session_id: "post-1",
    brief: { ...postBrief, audience: "LOW", role: "solutions architect" },
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.task, "draft");
  assert.equal(body.article, undefined, "a post turn has no article artifact");
  assert.match(body.post.text, /^<output>PROBE_POST_BODY/);
  assert.match(body.post.directives, /- Hook — TRADE_OFF: open by framing the trade-off most people ignore\./);
  assert.equal(body.post.hook, "TRADE_OFF");
  // The brief carried no forms, so no tag was required and no form is claimed.
  assert.equal(body.post.form, "");

  // The prompt is the adapter's: the entry's values reach it and no placeholder survives.
  const prompt = await readFile(join(workspace, "runs", "post-1", "prompt.txt"), "utf8");
  for (const value of ["PROBE_POST_CONTENT", "PROBE_POST_EXTRA", "PROBE_POST_FEEDBACK", "- Format — ", "TRADE_OFF: open by framing", "solutions architect", "## LOW"]) {
    assert.ok(prompt.includes(value), `${value} did not reach the post prompt`);
  }
  assert.ok(!/\{\{\s*[A-Z_]+\s*\}\}/.test(prompt), "a post placeholder was left unrendered");

  // No tools and no article file: the post cannot research and writes no artifact.
  const args = await readFile(join(workspace, "runs", "post-1", "args.txt"), "utf8");
  assert.match(args, /--no-tools/);
  await assert.rejects(readFile(join(workspace, "runs", "post-1", "article.md"), "utf8"));

  // The set is kept on disk so the gate reads the same one.
  const stored = JSON.parse(await readFile(join(workspace, "runs", "post-1", "directives.json"), "utf8"));
  assert.equal(stored.directives, body.post.directives);
});

test("a brief's forms and mapping reach the post prompt and the chosen form is returned", async () => {
  const brief = {
    ...postBrief,
    forms: ["story", "diagram", "PROBE_FORMS"],
    form_rules: "PROBE_FORM_RULES",
    extra_prompt: "PROBE_FORM_STORY",
  };
  const res = await turn({ lane: "post", task: "draft", session_id: "post-form", brief });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.post.form, "story");
  // The tag is the decision, never part of the post the caller publishes.
  assert.ok(!/<form>/.test(body.post.text), body.post.text);

  const prompt = await readFile(join(workspace, "runs", "post-form", "prompt.txt"), "utf8");
  for (const value of ["PROBE_FORMS", "PROBE_FORM_RULES", "<form>ID</form>"]) {
    assert.ok(prompt.includes(value), `${value} did not reach the post prompt`);
  }
});

test("an answer with no <form> when forms were offered returns no hint", async () => {
  const brief = { ...postBrief, forms: ["story", "diagram"] };
  const res = await turn({ lane: "post", task: "draft", session_id: "post-no-form", brief });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).post.form, "");
});

// The review tests seed the session's directives the way production stores them, so the
// gate's shape checks read a fixed format rather than the earlier draft test's random draw.
const REVIEW_DIRECTIVES = {
  hook: "TRADE_OFF: open by framing the trade-off most people ignore",
  hook_id: "TRADE_OFF",
  format: 'LIST BODY: a two-sentence lead, then exactly one list of 3-4 one-line items marked with "-", then a two-to-three-sentence close',
  length: "MEDIUM",
  closing: "SHARED EXPERIENCE: end by inviting others to share how they handle it, phrased as a statement, no question mark",
  directives: [
    "- Hook — TRADE_OFF: open by framing the trade-off most people ignore.",
    '- Format — LIST BODY: a two-sentence lead, then exactly one list of 3-4 one-line items marked with "-", then a two-to-three-sentence close.',
    "- Length — MEDIUM: aim for about 30 words, never fewer than 5 and never more than 60.",
    "- Closing — SHARED EXPERIENCE: end by inviting others to share how they handle it, phrased as a statement, no question mark.",
  ].join("\n"),
};

const COMPLIANT_PROBE_POST = [
  "A probe lead sentence. A second lead sentence.",
  "",
  "- probe item one",
  "- probe item two",
  "- probe item three",
  "",
  "A probe close sentence. Tell me how your team handles it.",
  "",
  "Source here: SOME_URL",
  "",
  "#ProbeOne #ProbeTwo #ProbeThree",
].join("\n");

const reviewBrief = { ...postBrief, min_words: 5, max_words: 60 };

async function seedReviewSession(sessionId) {
  const dir = join(workspace, "runs", sessionId);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "directives.json"), JSON.stringify(REVIEW_DIRECTIVES, null, 2));
}

test("the gate reviews the caller's post against the directives the draft was given", async () => {
  await seedReviewSession("post-review-pass");
  const res = await turn({
    lane: "post",
    task: "review",
    session_id: "post-review-pass",
    brief: reviewBrief,
    post: { text: COMPLIANT_PROBE_POST },
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.article, undefined);
  assert.equal(body.post.text, "<output>true</output><explanation>the post passed</explanation>");
  const prompt = await readFile(join(workspace, "runs", "post-review-pass", "prompt.txt"), "utf8");
  assert.match(prompt, /A probe lead sentence\./);
  // The counts and the mechanical verdicts are the server's, in the prompt, and the model
  // is not asked to recount or re-derive any of them.
  const count = postWordCount(COMPLIANT_PROBE_POST);
  assert.ok(prompt.includes(`- Word count: ${count} body words; the hard range is 5 to 60.`), prompt.slice(0, 400));
  assert.match(prompt, /one list of 3 items marked "-"/);
  assert.match(prompt, /Hashtags: 3 /);
  assert.ok(!/Count the words/.test(prompt), "the gate must not be asked to count");
  assert.match(prompt, /Never recount words/);
  assert.match(prompt, /TRADE_OFF: open by framing the trade-off most people ignore/);
  assert.match(prompt, /https:\/\/example\.com\/probe-post/);
  const args = await readFile(join(workspace, "runs", "post-review-pass", "args.txt"), "utf8");
  assert.match(args, /--no-tools/);
});

test("a rejected post carries the gate's reason in the verdict the retry reads", async () => {
  await seedReviewSession("post-review-reject");
  const res = await turn({
    lane: "post",
    task: "review",
    session_id: "post-review-reject",
    brief: reviewBrief,
    post: { text: `PROBE_REJECT_POST ${COMPLIANT_PROBE_POST}` },
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.post.text, "<output>false</output><explanation>PROBE_POST_REASON: the hook is missing</explanation>");
});

test("a post's take is stored, stripped from the body and judged in a fresh reader session", async () => {
  const draft = await turn({
    lane: "post",
    task: "draft",
    session_id: "post-take",
    brief: { ...postBrief, extra_prompt: "PROBE_POST_TAKE" },
  });
  assert.equal(draft.status, 200);
  const drafted = await draft.json();
  assert.equal(drafted.post.take, "PROBE_TAKE_CLAIM OF_THE_POST");
  assert.ok(!/<take>/.test(drafted.post.text), drafted.post.text);
  assert.equal(
    await readFile(join(workspace, "runs", "post-take", "take.txt"), "utf8"),
    "PROBE_TAKE_CLAIM OF_THE_POST\n"
  );

  const review = await turn({
    lane: "post",
    task: "review",
    session_id: "post-take",
    brief: { ...reviewBrief, audience: "LOW", role: "solutions architect" },
    post: { text: COMPLIANT_PROBE_POST },
  });
  assert.equal(review.status, 200);
  const reviewed = await review.json();
  assert.match(reviewed.post.text, /^<output>true<\/output>/);
  assert.equal(reviewed.post.reader.take, "PROBE_TAKE_CLAIM OF_THE_POST");
  assert.match(reviewed.post.reader.recall, /PROBE_POST_RECALL/);
  assert.equal(reviewed.post.reader.findings, "", "a pass carries no findings");

  const calls = await readCalls(workspace, "post-take");
  // The draft is one turn of the post's session; the recall and the review are two more,
  // in one fresh session of their own.
  assert.equal(calls.length, 3);
  assert.equal(calls[0].session, "post-take");
  assert.match(calls[1].session, /^post-take-reader-[a-f0-9]{8}$/);
  assert.equal(calls[2].session, calls[1].session);
  assert.ok(calls[2].prompt.includes("PROBE_TAKE_CLAIM OF_THE_POST"), "the take did not reach the review");
  assert.ok(calls[2].prompt.includes("PROBE_POST_RECALL"), "the recall did not reach the review");
  assert.ok(!/\{\{\s*[A-Z_]+\s*\}\}/.test(calls[2].prompt), "a review placeholder was left unrendered");
  // The recall sees the post and the profile only: no URL, feedback, directives or take.
  assert.ok(calls[1].prompt.includes("A probe lead sentence."), "the recall did not receive the post");
  assert.ok(calls[1].prompt.includes("LOW"));
  assert.ok(calls[1].prompt.includes("solutions architect"));
  assert.ok(!/\{\{\s*[A-Z_]+\s*\}\}/.test(calls[1].prompt), "a recall placeholder was left unrendered");
  for (const absent of ["example.com/probe-post", "PROBE_POST_FEEDBACK", "PROBE_TAKE_CLAIM", "open by framing the trade-off", "- Format — "]) {
    assert.ok(!calls[1].prompt.includes(absent), `the recall carries ${absent}`);
  }
});

test("a recall that contradicts the take fails the post, and its findings ride on the answer", async () => {
  await seedReviewSession("post-reader-fail");
  await writeFile(join(workspace, "runs", "post-reader-fail", "take.txt"), "the take the post must state\n");
  const text = COMPLIANT_PROBE_POST.replace("A probe lead sentence.", "A probe lead sentence PROBE_RECALL_DOUBTS.");
  const res = await turn({
    lane: "post",
    task: "review",
    session_id: "post-reader-fail",
    brief: reviewBrief,
    post: { text },
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.match(body.post.text, /^<output>false<\/output>/);
  assert.match(body.post.text, /the recall states a claim the take does not/);
  assert.match(body.post.reader.recall, /PROBE_RECALL_CONTRADICTS_TAKE/);
  assert.equal(body.post.reader.take, "the take the post must state");
  assert.match(body.post.reader.findings, /the recall states a claim the take does not/);
});

test("an unconditional code violation fails the post whatever the gate concluded", async () => {
  await seedReviewSession("post-review-merge");
  // The stub gate answers true; the post carries two hashtags where the rules require 3-5.
  const twoTags = COMPLIANT_PROBE_POST.replace("#ProbeOne #ProbeTwo #ProbeThree", "#ProbeOne #ProbeTwo");
  const res = await turn({
    lane: "post",
    task: "review",
    session_id: "post-review-merge",
    brief: reviewBrief,
    post: { text: twoTags },
  });
  assert.equal(res.status, 200);
  const text = (await res.json()).post.text;
  assert.match(text, /^<output>false<\/output>/);
  assert.match(text, /hashtags: 2 found, the rules require 3 to 5/);
  // The gate's own explanation still rides along for the retry.
  assert.match(text, /the post passed/);
});

test("a post review without the draft fails by name", async () => {
  const res = await turn({
    lane: "post",
    task: "review",
    session_id: "post-empty",
    brief: postBrief,
  });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error.message, /post\.text/);
});

test("the post lane refuses a task it does not have", async () => {
  const res = await turn({
    lane: "post",
    task: "audit",
    session_id: "post-audit",
    brief: postBrief,
    post: { text: "PROBE_POST_BODY" },
  });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error.message, /no audit task/);
});

test("an unknown lane is refused rather than served as an article", async () => {
  const res = await turn({
    lane: "podcast",
    task: "draft",
    session_id: "lane-unknown",
    brief: postBrief,
  });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error.message, /unknown lane podcast/);
});

test("a gate on a session with no stored directives draws and records one", async () => {
  const res = await turn({
    lane: "post",
    task: "review",
    session_id: "post-fresh-review",
    brief: postBrief,
    post: { text: "PROBE_POST_BODY" },
  });
  assert.equal(res.status, 200);
  const stored = JSON.parse(await readFile(join(workspace, "runs", "post-fresh-review", "directives.json"), "utf8"));
  assert.match(stored.directives, /- Format — /);
  assert.match(stored.directives, /- Closing — /);
});

// The row's hook is the curator's writ; a row without one is the normal pre-draft state, so
// the writer classifies on its own turn and the adapter records the choice.
const hookBrief = {
  ...postBrief,
  hook: "",
  hook_opening: "",
  hooks: [
    { id: "TRADE_OFF", when: "PROBE_WHEN_TRADE", opening: "PROBE_OPEN_TRADE" },
    { id: "CONTRARIAN", when: "PROBE_WHEN_CONTRA", opening: "PROBE_OPEN_CONTRA" },
  ],
};

test("a hook-less brief offers the eligibility list and the chosen hook becomes the session's", async () => {
  const brief = { ...hookBrief, extra_prompt: "PROBE_HOOK_TRADE_OFF" };
  const res = await turn({ lane: "post", task: "draft", session_id: "post-choose", brief });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.post.hook, "TRADE_OFF");
  const prompt = await readFile(join(workspace, "runs", "post-choose", "prompt.txt"), "utf8");
  for (const value of ["PROBE_WHEN_TRADE", "PROBE_OPEN_TRADE", "PROBE_WHEN_CONTRA", "<hook>ID</hook>"]) {
    assert.ok(prompt.includes(value), `${value} did not reach the post prompt`);
  }
  // The tag is the classification, never part of the post the caller publishes.
  assert.ok(!/<hook>/.test(body.post.text), body.post.text);

  const stored = JSON.parse(await readFile(join(workspace, "runs", "post-choose", "directives.json"), "utf8"));
  assert.equal(stored.hook_id, "TRADE_OFF");
  assert.match(stored.directives, /- Hook — TRADE_OFF: PROBE_OPEN_TRADE\./);
  assert.equal(stored.directives, body.post.directives, "the caller receives the set that was stored");
});

test("an assigned hook writes to it and the list is not offered", async () => {
  const brief = { ...postBrief, hooks: hookBrief.hooks };
  const res = await turn({ lane: "post", task: "draft", session_id: "post-assigned", brief });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.post.hook, "TRADE_OFF");
  const prompt = await readFile(join(workspace, "runs", "post-assigned", "prompt.txt"), "utf8");
  assert.match(prompt, /TRADE_OFF: open by framing the trade-off most people ignore/);
  assert.ok(!prompt.includes("PROBE_WHEN_TRADE"), "the list is not offered when a hook is assigned");
  const stored = JSON.parse(await readFile(join(workspace, "runs", "post-assigned", "directives.json"), "utf8"));
  assert.equal(stored.hook_id, "TRADE_OFF");
});

test("an answer with no <hook> when the list was offered fails by name", async () => {
  const res = await turn({ lane: "post", task: "draft", session_id: "post-no-hook", brief: hookBrief });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error.message, /carries no <hook> tag although the brief offered 2/);
  // Nothing was classified: the drawn set is stored with no hook, so the next turn offers the list.
  const stored = JSON.parse(await readFile(join(workspace, "runs", "post-no-hook", "directives.json"), "utf8"));
  assert.equal(stored.hook_id, "");
});

test("a hook id outside the offered list fails by name", async () => {
  const brief = { ...hookBrief, extra_prompt: "PROBE_HOOK_BOGUS" };
  const res = await turn({ lane: "post", task: "draft", session_id: "post-bad-hook", brief });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error.message, /<hook>WAR_STORY<\/hook>, which the brief's hook list does not carry/);
});

test("a retry whose directives carry a hook does not re-choose", async () => {
  // The same session as the first choice, and the model answers a different id: the stored
  // hook stands, because re-choosing per attempt would move the shape under the gate.
  const brief = { ...hookBrief, extra_prompt: "PROBE_HOOK_CONTRARIAN" };
  const res = await turn({ lane: "post", task: "draft", session_id: "post-choose", brief });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.post.hook, "TRADE_OFF");
  const prompt = await readFile(join(workspace, "runs", "post-choose", "prompt.txt"), "utf8");
  assert.ok(!prompt.includes("PROBE_WHEN_CONTRA"), "the retry does not re-offer the list");
  const stored = JSON.parse(await readFile(join(workspace, "runs", "post-choose", "directives.json"), "utf8"));
  assert.equal(stored.hook_id, "TRADE_OFF");
});

test("a turn that outlives its deadline fails by name, before the caller's timeout", async () => {
  // A second server with a half-second budget: the stub sleeps five. Without the deadline the
  // caller's 30-minute node answers "the connection was aborted"; with it the row names why.
  const port2 = port + 500;
  const base2 = `http://127.0.0.1:${port2}`;
  const workspace2 = join(dir, "workspace-deadline");
  const child2 = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      HOME: join(dir, "home"),
      PATH: `${join(dir, "bin")}:${process.env.PATH}`,
      SYMPOZIUM_WORKSPACE: workspace2,
      SYMPOZIUM_SESSION_PORT: String(port2),
      PI_WRITER_PROMPT_DIR: promptsDir,
      PI_WRITER_PROXY_PORT: "8181",
      PI_WRITER_TURN_DEADLINE_MS: "500",
      SYMPOZIUM_HARNESS_CONTRACT_VERSION: "v1alpha2",
      MODEL_NAME: "stub",
      MODEL_BASE_URL: "http://127.0.0.1:9/v1",
      OPENAI_API_KEY: "test-key",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  try {
    const until = Date.now() + 10000;
    while (Date.now() < until) {
      try { if ((await fetch(`${base2}/healthz`)).ok) break; } catch { /* not listening yet */ }
      await new Promise((r) => setTimeout(r, 50));
    }
    const res = await fetch(`${base2}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        lane: "post",
        task: "draft",
        session_id: "post-deadline",
        brief: { content: "Probe content for the deadline.", min_words: 10, max_words: 20, extra_prompt: "DEADLINE_PROBE" },
      }),
    });
    assert.equal(res.status, 400);
    assert.match((await res.json()).error.message, /exceeded its \d+-(second|minute) deadline/);
  } finally {
    child2.kill("SIGTERM");
  }
});

test("the role models split authoring from judging, and default to MODEL_NAME", async () => {
  // The main server carries only MODEL_NAME, so every turn rides it.
  await seedReviewSession("model-default");
  await turn({
    lane: "post",
    task: "review",
    session_id: "model-default",
    brief: reviewBrief,
    post: { text: COMPLIANT_PROBE_POST },
  });
  const defaultArgs = await readFile(join(workspace, "runs", "model-default", "args.txt"), "utf8");
  assert.match(defaultArgs, /--model stub --thinking/);

  // A second server with the two role names set apart: the draft rides the main name,
  // the gate rides the reviewer name, and models.json registers both.
  const port2 = port + 600;
  const base2 = `http://127.0.0.1:${port2}`;
  const home2 = join(dir, "home-models");
  const workspace2 = join(dir, "workspace-models");
  const child2 = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      HOME: home2,
      PATH: `${join(dir, "bin")}:${process.env.PATH}`,
      SYMPOZIUM_WORKSPACE: workspace2,
      SYMPOZIUM_SESSION_PORT: String(port2),
      PI_WRITER_PROMPT_DIR: promptsDir,
      PI_WRITER_PROXY_PORT: "8182",
      SYMPOZIUM_HARNESS_CONTRACT_VERSION: "v1alpha2",
      MODEL_NAME: "stub",
      MODEL_MAIN_NAME: "stub-main",
      MODEL_REVIEWER_NAME: "stub-review",
      MODEL_BASE_URL: "http://127.0.0.1:9/v1",
      OPENAI_API_KEY: "test-key",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  try {
    const until = Date.now() + 10000;
    while (Date.now() < until) {
      try { if ((await fetch(`${base2}/healthz`)).ok) break; } catch { /* not listening yet */ }
      await new Promise((r) => setTimeout(r, 50));
    }
    const models = JSON.parse(await readFile(join(home2, ".pi/agent/models.json"), "utf8"));
    assert.deepEqual(
      models.providers.sympozium.models.map((m) => m.id),
      ["stub-main", "stub-review"]
    );
    const turn2 = (body) =>
      fetch(`${base2}/v1/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const draft = await turn2({ lane: "post", task: "draft", session_id: "model-draft", brief: postBrief });
    assert.equal(draft.status, 200);
    const reviewDir = join(workspace2, "runs", "model-review");
    await mkdir(reviewDir, { recursive: true });
    await writeFile(join(reviewDir, "directives.json"), JSON.stringify(REVIEW_DIRECTIVES, null, 2));
    const review = await turn2({
      lane: "post",
      task: "review",
      session_id: "model-review",
      brief: reviewBrief,
      post: { text: COMPLIANT_PROBE_POST },
    });
    assert.equal(review.status, 200);
    assert.match(await readFile(join(workspace2, "runs", "model-draft", "args.txt"), "utf8"), /--model stub-main --thinking/);
    assert.match(await readFile(join(workspace2, "runs", "model-review", "args.txt"), "utf8"), /--model stub-review --thinking/);

    // The post review's two turns are one fresh session on the reviewer seat, not the draft's.
    const reviewCalls = await readCalls(workspace2, "model-review");
    assert.equal(reviewCalls.length, 2);
    assert.match(reviewCalls[0].session, /^model-review-reader-[a-f0-9]{8}$/);
    assert.equal(reviewCalls[1].session, reviewCalls[0].session);
    for (const call of reviewCalls) assert.equal(call.model, "stub-review");

    // The reader aspect's two turns ride the reviewer seat too, in a session of their own;
    // the other aspects stay in the entry's session.
    const aspects = await turn2({
      task: "aspects",
      session_id: "model-aspects",
      brief: { topic: "Probe", audience: "LOW", max_words: 900 },
      article: { title: "Probe", text: "## Install\n\nUse it." },
    });
    assert.equal(aspects.status, 200);
    const aspectCalls = await readCalls(workspace2, "model-aspects");
    assert.equal(aspectCalls.length, 5);
    for (const call of aspectCalls.slice(0, 3)) assert.equal(call.session, "model-aspects");
    assert.match(aspectCalls[3].session, /^model-aspects-reader-[a-f0-9]{8}$/);
    assert.equal(aspectCalls[4].session, aspectCalls[3].session);
    for (const call of aspectCalls.slice(3)) assert.equal(call.model, "stub-review");
  } finally {
    child2.kill("SIGTERM");
  }
});
