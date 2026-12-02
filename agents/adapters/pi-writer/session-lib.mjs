// Pure helpers for the pi-writer session server: request/artifact path safety, Pi's
// retry settings, and the source ledger the server verifies after every turn. Kept out
// of session-server.mjs so they can be unit-tested with `node --test` without starting
// the HTTP server.

import { basename, join, normalize, sep } from "node:path";
import { stat } from "node:fs/promises";
import { createHash } from "node:crypto";

// The shape session-server.mjs accepts for session_id: a run identifier that is
// safe as a single path segment. `.` and `..` are excluded even though the
// character class would allow them — as a directory segment they escape the runs
// directory.
export const SESSION_ID_RE = /^(?!\.{1,2}$)[a-zA-Z0-9._-]{1,80}$/;

// The two files a turn writes, and the only names the artifact route serves. A name
// outside this list is refused, so the route stays a whitelist rather than a path a
// caller can steer.
export const ARTICLE_NAME = "article.md";
export const LEDGER_NAME = "sources.json";

// A session container mounts the session PVC at /tmp and does not mount /workspace
// (only the Job path does). The default workspace must therefore live under /tmp, or
// the first turn fails with "mkdir '/workspace/runs'".
export const DEFAULT_SESSION_WORKSPACE = "/tmp/pi-writer";

export function isValidSessionId(value) {
  return typeof value === "string" && SESSION_ID_RE.test(value);
}

export function safeSessionId(value) {
  return isValidSessionId(value) ? value : "default";
}

// <workspace>/runs/<session_id> — one directory per session so a retry continues in
// place and a fresh row is isolated.
export function runDir(workspace, sessionId) {
  return join(workspace, "runs", safeSessionId(sessionId));
}

// Resolve a fetch to an absolute path inside the run directory, or null when the
// name is not an artifact this server writes. `basename` plus a prefix check makes
// traversal (`..`, absolute paths, separators) resolve to null rather than escape.
export function resolveArtifact(workspace, sessionId, name) {
  if (!isValidSessionId(sessionId)) return null;
  if (typeof name !== "string" || !isArticleArtifact(name)) return null;
  if (basename(name) !== name) return null;
  const dir = runDir(workspace, sessionId);
  const full = normalize(join(dir, name));
  if (full !== join(dir, name)) return null;
  if (!full.startsWith(dir + sep)) return null;
  return full;
}

export function isArticleArtifact(name) {
  return name === ARTICLE_NAME || name === LEDGER_NAME;
}

export function contentTypeFor(name) {
  if (name === ARTICLE_NAME) return "text/markdown; charset=utf-8";
  if (name === LEDGER_NAME) return "application/json; charset=utf-8";
  return "application/octet-stream";
}

// Pi names a transcript `<ISO timestamp>_<session id>.jsonl`; the timestamp carries
// no underscore, so the id is everything after the first one. Returns null for a
// name this server did not write, so a foreign file is never swept.
export function sessionIdFromTranscript(name) {
  const match = /^[^_]+_(.+)\.jsonl$/.exec(String(name ?? ""));
  return match ? match[1] : null;
}

// Expired run directories: older than the cutoff, and never the session in flight.
export function expiredRunDirs(entries, { cutoffMs, keep } = {}) {
  return entries
    .filter((e) => Number.isFinite(e.mtimeMs) && e.mtimeMs < cutoffMs && e.name !== keep)
    .map((e) => e.name);
}

// Expired transcripts: older than the cutoff, not the session in flight, and only
// names this server wrote (an unattributable file is left alone).
export function expiredTranscripts(entries, { cutoffMs, keep } = {}) {
  return entries
    .filter((e) => {
      if (!Number.isFinite(e.mtimeMs) || e.mtimeMs >= cutoffMs) return false;
      const id = sessionIdFromTranscript(e.name);
      return id !== null && id !== keep;
    })
    .map((e) => e.name);
}

// The gateway's streaming timeout, and the writer's own settings. Pi reads these
// from `<agent-dir>/settings.json`, which the session server writes beside the
// models.json it already writes; without the file Pi runs on the vendor's defaults
// (idle timeout 300s, three retries) and a stalled call has no tuned window at all.
//
// The idle timeout is the client's patience for one HTTP response, and the gateway's
// `stream_timeout` is the same wait on the far side of the proxy. The client must be
// the more patient of the two, or it abandons an attempt before the gateway reports
// what happened. Measured on the render lane 2026-10-16: the gateway's 30s per-read
// timeout killed nine consecutive attempts.
export const DEFAULT_GATEWAY_STREAM_TIMEOUT_MS = 120_000;
export const DEFAULT_RETRY = {
  idleTimeoutMs: 240_000,
  maxRetries: 6,
  baseDelayMs: 5_000,
  maxAgentDelayMs: 60_000,
};

// The wall clock for one turn. The caller's own HTTP node waits 30 minutes; a turn still
// going at 20 is looping, not thinking, and a turn killed by the caller's timeout leaves
// only "the connection was aborted" in the row. Failing here names the deadline instead and
// leaves the caller's timeout for the retry.
export const DEFAULT_TURN_DEADLINE_MS = 20 * 60 * 1000;

// The gateway's per-model `max_input_tokens`. LiteLLM serves 500000 for every
// model routed to OpenCode Go, so Pi's own window and the compaction trigger both scale from this
// one number: a deployment on a smaller model overrides it with PI_WRITER_CONTEXT_WINDOW.
export const DEFAULT_CONTEXT_WINDOW = 500_000;

// The gateway's per-model output cap. LiteLLM serves `max_output_tokens: 131072` beside the
// 500000 input limit, so this is the number Pi's request may reserve, not a preference of
// ours; a deployment that wants a smaller answer sets PI_WRITER_MAX_TOKENS.
export const DEFAULT_MODEL_MAX_TOKENS = 131_072;

// Pi compacts a session only when it is about to overflow: its default reserve is 16k, so a
// session is not compacted until the window is nearly gone, and a long-lived row sends a
// request the gateway truncates to a single character.
//
// The trigger is a share of the window, not a token count, so a deployment that changes the
// model keeps it. At 80% of 500000 it is 400000: the 65536 output cap still fits, and so
// does the summariser's own request. The reserve is floored at the output cap plus a margin,
// because a small window with a large cap would otherwise leave no room to answer in.
export const DEFAULT_COMPACTION = {
  triggerPercent: 80,
  keepPercent: 5,
  minimumReserveTokens: 16_384,
};

// The object Pi reads as settings.json. Throws rather than writing a file whose idle
// timeout would kill an attempt before the gateway could report why it failed.
export function agentSettings({
  idleTimeoutMs = DEFAULT_RETRY.idleTimeoutMs,
  maxRetries = DEFAULT_RETRY.maxRetries,
  baseDelayMs = DEFAULT_RETRY.baseDelayMs,
  maxAgentDelayMs = DEFAULT_RETRY.maxAgentDelayMs,
  gatewayStreamTimeoutMs = DEFAULT_GATEWAY_STREAM_TIMEOUT_MS,
  contextWindow = DEFAULT_CONTEXT_WINDOW,
  maxTokens = DEFAULT_MODEL_MAX_TOKENS,
  compactionTriggerPercent = DEFAULT_COMPACTION.triggerPercent,
  compactionKeepPercent = DEFAULT_COMPACTION.keepPercent,
} = {}) {
  if (!(idleTimeoutMs > gatewayStreamTimeoutMs)) {
    throw new Error(
      `the writer's idle timeout (${idleTimeoutMs}ms) must exceed the gateway's streaming timeout (${gatewayStreamTimeoutMs}ms)`
    );
  }
  if (!(compactionTriggerPercent > 0) || compactionTriggerPercent >= 100) {
    throw new Error(`the compaction trigger (${compactionTriggerPercent}%) must be between 0 and 100`);
  }
  if (!(compactionKeepPercent >= 0) || compactionKeepPercent >= compactionTriggerPercent) {
    throw new Error(
      `the kept-recent share (${compactionKeepPercent}%) must be smaller than the trigger (${compactionTriggerPercent}%)`
    );
  }
  const reserveTokens = Math.max(
    DEFAULT_COMPACTION.minimumReserveTokens,
    Math.ceil((contextWindow * (100 - compactionTriggerPercent)) / 100),
    // The answer needs room too: the reserve is what the request must leave free.
    Number(maxTokens) + DEFAULT_COMPACTION.minimumReserveTokens
  );
  return {
    httpIdleTimeoutMs: idleTimeoutMs,
    // Stated rather than left to the vendor's default: a silent change to it would
    // turn the retry window off, which is the whole of this configuration.
    retry: { enabled: true, maxRetries, baseDelayMs, maxAgentDelayMs },
    // Pi's own compaction, forced on and tuned: the summary is what the next process
    // resumes from, so a long-lived row cannot keep re-sending its whole history.
    // Pi takes these in tokens, so the shares are resolved here.
    compaction: {
      enabled: true,
      reserveTokens,
      keepRecentTokens: Math.floor((contextWindow * compactionKeepPercent) / 100),
    },
  };
}

// The catalog's GitHub server exposes 45 tools including writes; a read-only lane
// declares only these. The server stays hidden, so the rest cannot be reached by name.
export const GITHUB_READ_TOOLS = [
  "search_code",
  "search_repositories",
  "get_file_contents",
  "list_branches",
  "list_commits",
  "list_tags",
];
export const FIRECRAWL_READ_TOOLS = ["firecrawl_search", "firecrawl_scrape", "firecrawl_map"];

// The mcp.json Pi reads from `<agent-dir>/mcp.json`. The URLs come from the deployment,
// never the image: a release name is a cluster fact, and the core admission policy injects
// the two variables into this pod. A variable that is unset omits that server, and the
// instruction names the catalog only when it is there. `direct` is deliberate: codemode is
// the default exposure and would put a third calling convention between the model and a
// handful of read tools the instruction names by name.
export function mcpConfig({ githubUrl = "", firecrawlUrl = "" } = {}) {
  const direct = (tools) => Object.fromEntries(tools.map((tool) => [tool, "direct"]));
  const servers = {};
  if (githubUrl) {
    servers.github = {
      url: githubUrl,
      exposure: "hidden",
      toolExposure: direct(GITHUB_READ_TOOLS),
      description: "Search GitHub repositories for code, examples and documentation",
    };
  }
  if (firecrawlUrl) {
    servers.firecrawl = {
      url: firecrawlUrl,
      exposure: "hidden",
      toolExposure: direct(FIRECRAWL_READ_TOOLS),
      description: "Search and read documentation pages on the web",
    };
  }
  return { mcpServers: servers };
}

// The hosts the fleet writes about. The image default is what a session runs with
// when the caller names none; the caller's list wins because it is a property of the
// row's subject, not of the code.
export const DEFAULT_ARTICLE_SOURCE_HOSTS = [
  "github.com",
  "raw.githubusercontent.com",
  "datahub-local.alvsanand.com",
];

export function parseSourceHosts(value, fallback = DEFAULT_ARTICLE_SOURCE_HOSTS) {
  const list = Array.isArray(value) ? value : String(value ?? "").split(/[,\s]+/);
  const hosts = list
    .map((host) => String(host).trim().toLowerCase())
    .filter(Boolean)
    .map((host) => host.replace(/^https?:\/\//, "").replace(/\/.*$/, ""));
  return hosts.length ? [...new Set(hosts)] : [...fallback];
}

// The allowlist as the agent reads it, substituted into the instruction. The proxy,
// not this line, is what enforces it.
export function fillSourceHosts(text, hosts = DEFAULT_ARTICLE_SOURCE_HOSTS) {
  return String(text ?? "").replaceAll("{{ ARTICLE_SOURCE_HOSTS }}", hosts.join(", "));
}

// The drafting brief is rendered here, from the adapter's own prompt files, so the caller
// sends the entry's fields and never the prompt. An unknown placeholder is left visible:
// it is a prompt bug the turn should report, not a value to invent.
export function fillTemplate(text, vars = {}) {
  return String(text ?? "").replace(/{{\s*([A-Za-z0-9_]+)\s*}}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name] ?? "") : match
  );
}

// A fenced block's identity is its text with every whitespace run collapsed: the
// docs render the same YAML with other indentation and other blank lines, and a
// line-level match would accept `apiVersion: v1` as evidence for a whole manifest.
export function normaliseBlock(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

export function sha256Hex(value) {
  return createHash("sha256").update(String(value ?? ""), "utf8").digest("hex");
}

// Every fenced block in a Markdown body, with its info string. An unterminated fence
// is not a block: it is prose that was cut off, and the article gate rejects it as
// such rather than treating half a manifest as quoted.
export function extractFencedBlocks(markdown) {
  const blocks = [];
  const re = /^[ \t]*```([^\n`]*)\n([\s\S]*?)^[ \t]*```[ \t]*$/gm;
  let match;
  while ((match = re.exec(String(markdown ?? ""))) !== null) {
    const block = match[2].replace(/\n$/, "");
    if (block.trim()) blocks.push({ lang: match[1].trim(), block });
  }
  return blocks;
}

// The ledger's shape, in one place. A session may write either `{sources: [...]}` or
// a bare array; the server always rewrites it as the object, which is what n8n and
// the sheet column read. Unknown fields are kept so a server rewrite does not drop a
// field a later reader added.
export function normaliseLedgerEntry(entry) {
  const e = entry && typeof entry === "object" ? entry : {};
  const validated = String(e.validated ?? "none").trim().toLowerCase();
  return {
    ...e,
    block: String(e.block ?? ""),
    url: String(e.url ?? "").trim(),
    validated: validated === "dry-run" ? "dry-run" : "none",
    validation_error: String(e.validation_error ?? ""),
  };
}

export function parseLedger(text) {
  let data;
  try {
    data = typeof text === "string" ? JSON.parse(text) : text;
  } catch (err) {
    throw new Error(`sources.json is not valid JSON: ${err?.message ?? err}`);
  }
  const list = Array.isArray(data) ? data : data && Array.isArray(data.sources) ? data.sources : null;
  if (!list) throw new Error("sources.json carries no sources array");
  return list.map(normaliseLedgerEntry).filter((entry) => entry.block.trim() !== "");
}

export function serialiseLedger(sources) {
  return `${JSON.stringify({ sources: sources.map(normaliseLedgerEntry) }, null, 2)}\n`;
}

// The proxy applies the same host policy the source allowlist states: it reads a CONNECT
// target, so the host checks are its whole decision. Kept here because the ledger no longer
// fetches anything, and the proxy still has to answer.
const PRIVATE_V4 = [
  [/^0\./, 8],
  [/^10\./, 8],
  [/^100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\./, 10],
  [/^127\./, 8],
  [/^169\.254\./, 16],
  [/^172\.(1[6-9]|2[0-9]|3[01])\./, 12],
  [/^192\.168\./, 16],
];

function isPrivateIPv4(host) {
  const parts = host.split(".");
  if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p) || Number(p) > 255)) return false;
  return PRIVATE_V4.some(([re]) => re.test(host));
}

function isPrivateIPv6(host) {
  const h = host.toLowerCase();
  if (h.includes(".")) {
    // An IPv4-mapped or IPv4-embedded form: the trailing dotted quad is the address.
    const tail = h.slice(h.lastIndexOf(":") + 1);
    if (isPrivateIPv4(tail)) return true;
  }
  if (h === "::1" || h === "::") return true;
  if (/^fe[89ab]/.test(h)) return true; // link-local fe80::/10
  if (/^f[cd]/.test(h)) return true; // unique local fc00::/7
  return false;
}

export function isBlockedHostname(value) {
  const host = String(value ?? "").trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  return isPrivateIPv4(host) || isPrivateIPv6(host);
}

// Only the loopback exemption from the address policy, for the one caller that must reach
// a stub on its own machine. It does not extend to link-local or private ranges: an
// allowed loopback is not a reason to let a redirect reach 169.254.169.254.
export function isLoopbackHostname(value) {
  const host = String(value ?? "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host === "::1") return true;
  return /^127\./.test(host);
}

export function hostAllowed(host, allowedHosts = []) {
  const name = String(host ?? "").trim().toLowerCase();
  return allowedHosts.some((allowed) => {
    const a = String(allowed).trim().toLowerCase();
    return a !== "" && (name === a || name.endsWith(`.${a}`));
  });
}

// The page's text for a block, found as a contiguous run of the block's tokens
// with any whitespace between them. Returns null when the page does not carry it.
export function findExcerpt(body, block) {
  const tokens = normaliseBlock(block).split(" ").filter(Boolean);
  if (!tokens.length) return null;
  const escape = (token) => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(tokens.map(escape).join("\\s+"));
  const match = re.exec(String(body ?? ""));
  return match ? match[0] : null;
}

// A name is a token whose presence on a page means something: it carries a digit or a
// separator, so `k8s-ops`, `gpt-4o`, `sympozium.ai/v1alpha1` and `OPENAI_API_KEY` are names
// while `the` and `running` are prose. A plain word being on a page proves nothing, and
// checking it would only make every block pass.
export function isNameToken(token) {
  const value = String(token ?? "").trim().replace(/^["'`]+|["'`]+$/g, "");
  if (value.length < 2 || value.length > 120) return false;
  if (!/^[A-Za-z0-9][A-Za-z0-9._/@:-]*$/.test(value)) return false;
  if (/^\d+$/.test(value)) return false;
  if (/^(true|false|null|yes|no)$/i.test(value)) return false;
  return /[0-9]/.test(value) || /[-_/:.@]/.test(value);
}

// A value with whitespace in it is prose, not a name: `systemPrompt: "You are a lead."` names
// nothing a page has to carry, and splitting it produced findings like `team.` on no page. An
// inline list or map is the exception, because its members are names.
function valueNames(value) {
  const text = String(value ?? "").trim().replace(/^["']|["']$/g, "");
  if (!text) return [];
  if (/^[[{]/.test(text)) {
    return text
      .replace(/^[[{]/, "")
      .replace(/[\]}]$/, "")
      .split(/[\s,]+/)
      .filter(Boolean)
      .filter(isNameToken);
  }
  if (/\s/.test(text)) return [];
  return isNameToken(text) ? [text] : [];
}

function yamlNames(block) {
  const names = new Set();
  const problems = [];
  const lines = String(block ?? "").split("\n");
  // Only a `|` or `>` key opens a scalar whose body may sit at any indentation; any other
  // unindented line that is not a field is a syntax error, not prose.
  let previousWasScalar = false;
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    const text = line.trim();
    if (!text || text.startsWith("#")) {
      previousWasScalar = false;
      continue;
    }
    if (/\t/.test(line.slice(0, line.length - line.trimStart().length))) {
      problems.push("a tab indents a line");
    }
    if ((line.match(/"/g) || []).length % 2) problems.push("an unbalanced double quote");
    const key = /^\s*(?:-\s+)?([A-Za-z0-9_.\-/]+):(?:\s|$)/.exec(line);
    if (key) {
      // A field name is evidence even when it is a plain word: it is the schema.
      names.add(key[1]);
      const rest = line.slice(key[0].length);
      for (const name of valueNames(rest)) names.add(name);
      previousWasScalar = /^[|>][-+]?$/.test(rest.trim());
      continue;
    }
    if (/^\s*-\s+/.test(line)) {
      for (const name of valueNames(line.replace(/^\s*-\s+/, ""))) names.add(name);
      previousWasScalar = false;
      continue;
    }
    // A block scalar's body or an indented continuation is prose the page carries whole.
    if (previousWasScalar || /^\s+\S/.test(line)) {
      previousWasScalar = false;
      continue;
    }
    problems.push(`an unparsed line: ${text.slice(0, 40)}`);
  }
  return { names: [...names], problems };
}

function shellNames(block) {
  const names = new Set();
  const commands = String(block ?? "").replace(/\\\n/g, " ");
  for (const line of commands.split("\n")) {
    const text = line.replace(/#.*$/, "").trim();
    if (!text) continue;
    const tokens = text.split(/\s+/).filter(Boolean);
    const head = tokens[0];
    if (head && /^[A-Za-z][A-Za-z0-9._-]*$/.test(head)) names.add(head);
    for (const token of tokens) {
      if (/^--?[A-Za-z][A-Za-z0-9-]*$/.test(token)) names.add(token);
      const assignment = /^([A-Za-z_][A-Za-z0-9_]*)=(.+)$/.exec(token);
      if (assignment) {
        names.add(assignment[1]);
        for (const name of valueNames(assignment[2])) names.add(name);
        continue;
      }
      for (const name of valueNames(token)) names.add(name);
    }
  }
  return { names: [...names], problems: [] };
}

function jsonNames(block) {
  let data;
  try {
    data = JSON.parse(block);
  } catch (err) {
    return { names: [], problems: [`not valid JSON: ${String(err.message).slice(0, 60)}`] };
  }
  const names = new Set();
  const walk = (value) => {
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (value && typeof value === "object") {
      for (const [key, inner] of Object.entries(value)) {
        names.add(key);
        walk(inner);
      }
      return;
    }
    if (typeof value === "string") for (const name of valueNames(value)) names.add(name);
  };
  walk(data);
  return { names: [...names], problems: [] };
}

// The names a block uses, by the language it fences itself as. The languages the articles
// actually fence are YAML, shell, JSON and plain output; anything else is checked for the
// same distinctive tokens, because an output block naming an invented object has to fail.
export function blockNames(block, lang = "") {
  const language = String(lang || "").trim().toLowerCase();
  if (["yaml", "yml"].includes(language)) return yamlNames(block);
  if (["bash", "sh", "shell", "console", "zsh"].includes(language)) return shellNames(block);
  if (["json", "jsonc"].includes(language)) return jsonNames(block);
  return { names: valueNames(block), problems: [] };
}

// The page that carries the most of a block's names, and the names no page carries.
export function verifyBlock(block, lang, pages) {
  const scraped = (Array.isArray(pages) ? pages : []).filter((page) => page && page.url && page.text);
  const { names, problems } = blockNames(block, lang);
  const missing = names.filter((name) => !scraped.some((page) => page.text.includes(name)));
  let best = null;
  let bestHits = -1;
  for (const page of scraped) {
    const hits = names.filter((name) => page.text.includes(name)).length;
    if (hits > bestHits) {
      best = page;
      bestHits = hits;
    }
  }
  return { names, missing, problems, page: best, hits: Math.max(bestHits, 0) };
}

// One entry per fenced block, from the pages this turn actually scraped. The transcript is
// the evidence the server already holds: the pod brokered the request and received the text,
// so a block that appears in it was read, and one that does not was not.
//
// What the model saw is what counts, truncation prefix included: a fence that only exists
// further down the page was never read and must not verify.
export function transcriptPages(rows) {
  const calls = new Map();
  const spill = new Map();
  const pages = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const message = row && row.type === "message" ? row.message : null;
    if (!message || !Array.isArray(message.content)) continue;
    if (message.role === "assistant") {
      for (const part of message.content) {
        if (part && part.type === "toolCall" && part.id) {
          calls.set(part.id, { name: part.name, args: part.arguments || {} });
        }
      }
      continue;
    }
    if (message.role !== "toolResult") continue;
    const call = calls.get(message.toolCallId);
    const toolName = String(message.toolName || call?.name || "");
    const text = message.content
      .filter((part) => part && part.type === "text" && typeof part.text === "string")
      .map((part) => part.text)
      .join("\n");
    if (!text.trim()) continue;
    // A scrape is a page. A long one arrives with its middle removed and its full text spilled
    // to a file, so a later `read` of that file is the same page, not a different source.
    if (/firecrawl_scrape$/.test(toolName)) {
      const url = String(call?.args?.url || "").trim();
      if (!url) continue;
      const spilled = String(message.details?.fullOutputPath || "").trim();
      if (spilled) spill.set(spilled, url);
      pages.push({ url, text: unwrapScrapeText(text) });
      continue;
    }
    if (toolName === "read" || /(^|__)read$/.test(toolName)) {
      const url = spill.get(String(call?.args?.path || "").trim());
      if (url) pages.push({ url, text });
    }
  }
  return pages;
}

function unescapeTruncatedMarkdown(value) {
  const match = /"markdown"\s*:\s*"/.exec(value);
  if (!match) return null;
  const source = value.slice(match.index + match[0].length);
  const simple = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", '"': '"', "\\": "\\", "/": "/" };
  let out = "";
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === '"') break;
    if (char !== "\\") {
      out += char;
      continue;
    }
    const next = source[i + 1];
    if (next === undefined) break;
    if (next === "u" && /^[0-9a-fA-F]{4}$/.test(source.slice(i + 2, i + 6))) {
      out += String.fromCharCode(parseInt(source.slice(i + 2, i + 6), 16));
      i += 5;
      continue;
    }
    out += Object.prototype.hasOwnProperty.call(simple, next) ? simple[next] : `\\${next}`;
    i += 1;
  }
  return out;
}

// Firecrawl answers markdown directly or wraps it in `{"markdown": ...}` depending on the
// server version; both reach the transcript, and the wrapper is not part of the page.
function unwrapScrapeText(text) {
  const raw = String(text ?? "");
  const braced = raw.indexOf("{");
  const start = raw.startsWith("{") ? 0 : braced > -1 && /^[^{]*\{\s*"markdown"/.test(raw) ? braced : -1;
  if (start < 0) return raw;
  try {
    const body = JSON.parse(raw.slice(start));
    if (typeof body?.markdown === "string") return body.markdown;
    if (typeof body?.data?.markdown === "string") return body.data.markdown;
  } catch {
    // A tool result the output cap truncated is not parseable JSON, but it is still the page's
    // text, escaped — measured on dbt's lint docs, whose `[sqlfluff]` block went unmatched.
    const partial = unescapeTruncatedMarkdown(raw.slice(start));
    if (partial !== null) return partial;
  }
  return raw;
}

export function deriveLedger({ article, pages } = {}) {
  const scraped = (Array.isArray(pages) ? pages : []).filter((page) => page && page.url && page.text);
  const sources = [];
  const unquoted = [];
  const unquotedBlocks = [];
  for (const fenced of extractFencedBlocks(String(article ?? ""))) {
    const key = normaliseBlock(fenced.block);
    if (!key) continue;
    const firstLine = fenced.block.split("\n")[0].trim().slice(0, 120);
    // A byte-for-byte copy is the strongest evidence and needs no names: the page carries
    // the block itself.
    const exact = scraped.find((candidate) => findExcerpt(candidate.text, fenced.block) !== null);
    if (exact) {
      sources.push({
        block: fenced.block,
        url: exact.url,
        validated: "none",
        validation_error: "",
        found: true,
        mode: "quoted",
        sha256: sha256Hex(key),
        excerpt: findExcerpt(exact.text, fenced.block),
        status: 200,
        body_sha256: sha256Hex(exact.text),
      });
      continue;
    }
    // Anything else is a composed block, and composes are how an article shows a resource
    // the docs describe rather than one they print. It is evidence when every name it uses
    // is on a page this session read; an invented object (a name no page carries) still fails.
    const verdict = verifyBlock(fenced.block, fenced.lang, scraped);
    if (verdict.problems.length || verdict.missing.length) {
      const reason = [...verdict.problems, ...verdict.missing.map((name) => `"${name}" is on no page`)].join("; ");
      unquoted.push(firstLine);
      unquotedBlocks.push({ block: fenced.block, firstLine, lang: fenced.lang, reason });
      continue;
    }
    if (!verdict.names.length) {
      // Nothing checkable in it and no page carries it whole: treat it as unverified.
      unquoted.push(firstLine);
      unquotedBlocks.push({ block: fenced.block, firstLine, lang: fenced.lang, reason: "no name in it can be checked" });
      continue;
    }
    sources.push({
      block: fenced.block,
      url: verdict.page ? verdict.page.url : "",
      validated: "none",
      validation_error: "",
      found: true,
      mode: "derived",
      names: verdict.names.length,
      missing: [],
      sha256: sha256Hex(key),
      excerpt: "",
      status: 200,
      body_sha256: verdict.page ? sha256Hex(verdict.page.text) : "",
    });
  }
  return { sources, unquoted, unquotedBlocks };
}

export function splitArticle(markdown) {
  const raw = String(markdown || "");
  const block = /<article>([\s\S]*?)<\/article>/.exec(raw);
  const inner = (block ? block[1] : raw).trim();
  const head = /^#\s+(.+?)\s*$/;
  let title = "";
  const body = [];
  for (const line of inner.split("\n")) {
    if (!title && body.length === 0 && head.test(line.trim())) {
      title = line.trim().replace(head, "$1");
      continue;
    }
    body.push(line);
  }
  return { title, text: body.join("\n").trim() };
}

// A marker is an instruction to the publishing step, not prose the reader counts.
export function articleWordCount(text) {
  return String(text || "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .split(/\s+/)
    .filter(Boolean).length;
}

// The post's body without its tail: the source line and the hashtag block are structure the
// rules fix, not words the author counted. The gate is handed this number because a model
// asked to count is off by up to 45% in both directions (196 read as ~150, 214 as ~310) and
// fails compliant drafts on its own arithmetic.
export function postWordCount(text) {
  const raw = String(text || "");
  const block = /<output>([\s\S]*?)<\/output>/i.exec(raw);
  return (block ? block[1] : raw)
    .replace(/<hook>[\s\S]*?<\/hook>/gi, " ")
    .replace(/<form>[\s\S]*?<\/form>/gi, " ")
    .replace(/^.*source here:\s*\S.*$/gim, " ")
    .replace(/^\s*(?:#[A-Za-z0-9_]+[ \t]*)+$/gm, " ")
    .split(/\s+/)
    .filter(Boolean).length;
}

// ---------------------------------------------------------------------------
// The post gate's deterministic checks.
//
// The gate used to re-derive every one of these inside the model and got them wrong: it
// read a 196-word body as ~150 and failed a compliant draft on its own arithmetic. Each
// check below is a count or a string the server already holds, so the verdict is computed
// here, stated in the prompt as a fact the gate may not recount, and enforced on the answer
// the same way the article lane's `merge_article_verdict` beats its reviewer. The rules
// they check are the drafter's own (`linkedin_post_rules.md` and `ai_speak.md`), so a
// violation is always something the drafter was told and can fix.

// A sentence ends on `.`, `!` or `?` followed by whitespace or the end, except after a
// short abbreviation or a single-letter initial. Deliberately conservative: a miscount
// here is a false fail, so an ambiguous period stays inside the sentence.
const SENTENCE_ABBREV = new Set(["e.g", "i.e", "etc", "vs", "dr", "mr", "mrs", "ms", "inc", "ltd", "jr", "sr", "approx"]);

export function postSentences(text) {
  const cleaned = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!cleaned) return 0;
  const sentences = [];
  for (const fragment of cleaned.split(/(?<=[.!?])\s+/).filter(Boolean)) {
    const previous = sentences[sentences.length - 1];
    // A standalone initial ("S.") or a known short abbreviation ("e.g.") owns its period;
    // the boundary keeps a normal sentence end ("…two.") from reading as one.
    const abbrev = previous ? /(?:^|\s)([A-Za-z](?:\.[A-Za-z])*\.)\s*$/.exec(previous) : null;
    const isAbbrev =
      abbrev && (/^[A-Za-z]\.$/.test(abbrev[1]) || SENTENCE_ABBREV.has(abbrev[1].replace(/\.$/, "").toLowerCase()));
    if (isAbbrev) {
      sentences[sentences.length - 1] = `${previous} ${fragment}`;
      continue;
    }
    sentences.push(fragment);
  }
  return sentences.length;
}

// The post's structural facts: paragraphs with their sentence counts, list blocks with
// their marker and item counts, the tail (source line and hashtags) and the two ends the
// directives constrain. Pure reading — no verdicts here.
export function postStructure(raw) {
  const text = String(raw ?? "");
  const block = /<output>([\s\S]*?)<\/output>/i.exec(text);
  const body = (block ? block[1] : text)
    .replace(/<hook>[\s\S]*?<\/hook>/gi, " ")
    .replace(/<form>[\s\S]*?<\/form>/gi, " ");
  const hashtags = (body.match(/#[A-Za-z0-9_]+/g) || []);
  const lines = body.split("\n");
  const sourceIndex = lines.findIndex((line) => /^.*source here:\s*\S.*$/i.test(line));
  const sourceLine = sourceIndex >= 0 ? lines[sourceIndex].trim() : "";
  const isHashtagLine = (line) => /^\s*(?:#[A-Za-z0-9_]+[ \t]*)+$/.test(line);
  const isMarker = (line) => /^\s*(?:[-*•]|\d+[.)])\s+\S/.test(line);

  // The prose the directives shape: everything before the source line, minus hashtag lines.
  const bodyLines = lines.slice(0, sourceIndex >= 0 ? sourceIndex : lines.length).filter((line) => !isHashtagLine(line));
  const blocks = [];
  let current = null;
  for (const line of bodyLines) {
    if (!line.trim()) {
      current = null;
      continue;
    }
    if (isMarker(line)) {
      if (!current || current.kind !== "list") {
        current = { kind: "list", items: [], markers: new Set(), nested: 0, lines: [] };
        blocks.push(current);
      }
      const marker = /^\s*(?:([-*•])|(\d+)[.)])/.exec(line);
      current.markers.add(marker[1] ? "-" : `${marker[2]}.`);
      if (/^\s{2,}/.test(line)) current.nested += 1;
      current.items.push(line.trim());
      current.lines.push(line);
      continue;
    }
    if (!current || current.kind !== "paragraph") {
      current = { kind: "paragraph", lines: [] };
      blocks.push(current);
    }
    current.lines.push(line);
  }
  const paragraphs = [];
  const lists = [];
  for (const b of blocks) {
    if (b.kind === "paragraph") {
      const textOf = b.lines.join(" ").trim();
      paragraphs.push({ text: textOf, sentences: postSentences(textOf), lines: b.lines.length, blockIndex: blocks.indexOf(b) });
    } else {
      lists.push({
        markers: [...b.markers],
        items: b.items.length,
        nested: b.nested,
        numbered: b.items.map((item) => Number(/^(\d+)[.)]/.exec(item)?.[1] ?? 0)),
        blockIndex: blocks.indexOf(b),
      });
    }
  }
  const firstListAt = lists.length ? lists[0].blockIndex : -1;
  const lastListAt = lists.length ? lists[lists.length - 1].blockIndex : -1;
  const nonEmpty = bodyLines.filter((line) => line.trim());
  return {
    paragraphs,
    lists,
    bodyText: bodyLines.join(" "),
    lead: firstListAt >= 0 ? paragraphs.filter((p) => p.blockIndex < firstListAt) : (lists.length ? [] : paragraphs),
    close: lastListAt >= 0 ? paragraphs.filter((p) => p.blockIndex > lastListAt) : (lists.length ? [] : paragraphs),
    asterisks: (body.match(/\*/g) || []).length,
    bold: (body.match(/\*\*[^*\n]+\*\*/g) || []).length,
    hashtags,
    sourceLine,
    sourcePlaceholder: /^source here:\s*some_url\s*$/i.test(sourceLine),
    firstLine: nonEmpty[0]?.trim() ?? "",
    lastLine: nonEmpty[nonEmpty.length - 1]?.trim() ?? "",
    lastSentence: (() => {
      const last = nonEmpty[nonEmpty.length - 1] ?? "";
      const sentences = last.split(/(?<=[.!?])\s+/).filter(Boolean);
      return (sentences[sentences.length - 1] ?? last).trim();
    })(),
  };
}

// The banned frames, scaffolds and stock closers, from `ai_speak.md` and the rules file.
// Exact strings, matched on a normalised copy: the drafter reads the same lists, so a hit
// is a rule it was given, never an inference. "In today's" only bans the opening frame —
// the review bullet names it as an opener, and a mid-post "in today's release notes" is
// the subject, not scaffolding.
const POST_BANNED_ANYWHERE = [
  "a common misconception is that",
  "it's a common misconception",
  "most people think",
  "it's no secret that",
  "picture this",
  "main takeaways",
  "key points",
  "in summary",
  "in conclusion",
  "to sum up",
  "let's explore",
  "here's what you need to know",
  "curious how other teams",
  "in today's fast-paced world",
  "in today's world",
  "it's worth noting that",
  "let's dive in",
  "at the end of the day",
  "when it comes to",
  "a testament to",
  "the world of",
  "at its core",
  "navigate the landscape",
];

function normaliseForMatch(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[\u2018\u2019\u201B]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, " ");
}

// The directive's key: "LIST BODY: a two-sentence lead…" → "LIST BODY". The stored object
// carries the drawn text; a directives block that arrived without it is read off its lines,
// so a re-seeded session checks against the same keys production drew.
export function postDirectiveKeys(chosen) {
  const base = chosen && typeof chosen === "object" ? chosen : {};
  const fromText = (field) => String(base[field] ?? "").split(":")[0].trim().toUpperCase();
  const directives = String(base.directives ?? "");
  const fromLine = (label) => {
    const match = new RegExp(`^- ${label} — ([^:.]+)[:.]`, "m").exec(directives);
    return match ? match[1].trim().toUpperCase() : "";
  };
  const length = /^- Length — ([A-Z ]+): aim for about (\d+) words/m.exec(directives);
  return {
    format: fromText("format") || fromLine("Format"),
    closing: fromText("closing") || fromLine("Closing"),
    hook: String(base.hook_id ?? "").trim().toUpperCase(),
    length: String(base.length ?? "").trim().toUpperCase() || (length ? length[1].trim() : ""),
    lengthTarget: length ? Number(length[2]) : 0,
  };
}

// The URL's host class, stated so the gate applies the right attribution rule instead of
// re-deriving the host from a string: the subdomain misread ("datahub-local.alvsanand.com
// is not alvsanand.com") failed five compliant drafts.
export function attributionHostFact(url) {
  const raw = String(url ?? "").trim();
  if (!raw) return { host: "", own: false, fact: "The brief carries no URL; judge attribution from the content alone." };
  let host = raw.toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const own = host === "alvsanand.com" || host.endsWith(".alvsanand.com");
  // The host class only: what follows from it (who may claim the work) is stated in
  // linkedin_post_rules.md and linkedin_post_review.md, which both receive the URL.
  return {
    host,
    own,
    fact: `Attribution host: ${host} is ${own ? "" : "not "}under alvsanand.com.`,
  };
}

// Every deterministic verdict the post gate needs, as stated facts plus the violations
// that fail the post whatever the model concludes. `format` and `closing` are directive
// keys (postDirectiveKeys); the word range is the brief's.
export function postCodeChecks({ text, wordCount, minWords, maxWords, format = "", closing = "", length = "", lengthTarget = 0, url = "" } = {}) {
  const facts = [];
  const violations = [];
  const structure = postStructure(text);
  const min = Number(minWords) || 0;
  const max = Number(maxWords) || 0;
  const count = Number(wordCount);

  // Word count: the server's number against the brief's range (postWordCount strips the
  // tail, so the count and the range speak about the same body). The length band's target
  // is stated beside it as the aim it is: a gate that reads "FULL: about 285" as a second
  // bound failed a 214-word post a human had just asked to make shorter.
  if (Number.isFinite(count) && min > 0 && max > 0) {
    const inside = count >= min && count <= max;
    const band = length
      ? ` The length directive is ${length}${Number(lengthTarget) > 0 ? `, whose target of about ${lengthTarget} words is an aim inside that range, not a second bound` : ""}.`
      : "";
    facts.push(`- Word count: ${count} body words; the hard range is ${min} to ${max}. ${inside ? "PASS" : "FAIL"}.${band}`);
    if (!inside) {
      violations.push(
        count < min
          ? `word count: ${count} body words, below the ${min} minimum — extend the body`
          : `word count: ${count} body words, above the ${max} maximum — cut at least ${count - max} words`
      );
    }
  }

  // Source line and hashtags: the fixed tail the rules state.
  if (structure.sourceLine) {
    facts.push(`- Source line: present — "${structure.sourceLine}". ${structure.sourcePlaceholder ? "PASS" : "The caller may have rendered the URL; the line is present."}`);
  } else {
    facts.push("- Source line: MISSING. FAIL.");
    violations.push("source line: the post does not end with the `Source here: SOME_URL` line before the hashtags");
  }
  const tagCount = structure.hashtags.length;
  const tagsInside = tagCount >= 3 && tagCount <= 5;
  facts.push(`- Hashtags: ${tagCount} (${structure.hashtags.join(" ") || "none"}); the rules require 3 to 5. ${tagsInside ? "PASS" : "FAIL"}.`);
  if (!tagsInside) {
    violations.push(`hashtags: ${tagCount} found, the rules require 3 to 5 technical hashtags after the source line`);
  }

  // Banned frames: exact strings from the lists the drafter reads.
  const haystack = normaliseForMatch(structure.bodyText);
  const firstLine = normaliseForMatch(structure.firstLine);
  const hits = POST_BANNED_ANYWHERE.filter((phrase) => haystack.includes(phrase));
  if (/^in today's/.test(firstLine)) hits.push("in today's… (opening frame)");
  if (hits.length) {
    facts.push(`- Banned frames: FOUND — ${hits.map((h) => `"${h}"`).join(", ")}. FAIL.`);
    for (const hit of hits) violations.push(`banned frame: "${hit}" appears; the rules ban it by name — state the point flatly instead`);
  } else {
    facts.push("- Banned frames: none of the banned openers, scaffolds or stock closers appears. PASS.");
  }

  // Format against the assigned directive. The counts are stated so the gate compares two
  // given numbers instead of counting prose (its miscounts are what failed compliant
  // drafts). A FAIL here is not merged into the verdict: the documented human override —
  // a PURE PROSE draw whose reviewer asked for the list instead (execution 17350) — means
  // the shape follows the Reviewer Feedback, which only the gate can weigh.
  const paragraphFacts = (label, list) =>
    list.length
      ? `${label}: ${list.length} paragraph${list.length > 1 ? "s" : ""} (${list.map((p) => `${p.sentences} sentence${p.sentences === 1 ? "" : "s"}`).join(", ")})`
      : `${label}: none`;
  const listFacts = structure.lists.length
    ? structure.lists
        .map((l) => `one list of ${l.items} items marked "${l.markers.join("/")}"${l.nested ? ` with ${l.nested} nested` : ""}`)
        .join("; ")
    : "no list";
  const shapeFacts = `${listFacts}; ${paragraphFacts("lead", structure.lead)}; ${paragraphFacts("close", structure.close)}; ${structure.asterisks} asterisk(s)`;

  if (format === "LIST BODY" || format === "NUMBERED LIST") {
    const wantMarker = format === "LIST BODY" ? "-" : "N.";
    const problems = [];
    if (structure.lists.length !== 1) problems.push(`${structure.lists.length} lists; ${format} allows exactly one`);
    else {
      const list = structure.lists[0];
      if (list.items < 3 || list.items > 4) problems.push(`the list carries ${list.items} items; the directive requires 3 to 4 one-line items`);
      const wrongMarker =
        format === "LIST BODY"
          ? list.markers.some((m) => m !== "-")
          : list.markers.some((m) => !/^\d+\.$/.test(m));
      if (wrongMarker) problems.push(`the items are marked "${list.markers.join("/")}", not "${wantMarker}" as assigned`);
      if (format === "NUMBERED LIST") {
        const expected = list.numbered.map((_, i) => i + 1);
        if (JSON.stringify(list.numbered) !== JSON.stringify(expected)) {
          problems.push(`the item numbers are ${list.numbered.join(",")}, not the sequence 1 to ${list.items}`);
        }
      }
      if (list.nested) problems.push(`${list.nested} nested item(s); the directive allows no nesting`);
    }
    if (structure.asterisks) problems.push(`${structure.asterisks} asterisk(s); the rules allow no bold and no asterisks`);
    facts.push(`- Format: ${format} assigned. Measured — ${shapeFacts}. ${problems.length ? `FAIL: ${problems.join("; ")}.` : "PASS"}`);
  } else if (format === "PURE PROSE") {
    const problems = [];
    if (structure.lists.length) problems.push(`${structure.lists.length} list(s); PURE PROSE carries no list at all`);
    if (structure.asterisks) problems.push(`${structure.asterisks} asterisk(s); the rules allow no bold and no asterisks`);
    // The two named failures of the prose shape are mechanical: the one-line stack a human
    // rejected twice (execution 16563) and the five-sentence block. Paragraph and sentence
    // counts ride along as stated facts either way.
    const counts = structure.paragraphs.map((p) => p.sentences);
    if (structure.paragraphs.length < 3 || structure.paragraphs.length > 4) {
      problems.push(`${structure.paragraphs.length} paragraphs; the directive asks for 3 to 4`);
    }
    if (counts.some((n) => n >= 5)) problems.push("a paragraph of five or more sentences; the rules allow no five-sentence block");
    if (counts.some((n, i) => i > 0 && n === 1 && counts[i - 1] === 1)) {
      problems.push("two single-sentence paragraphs in a row; the rules ban the one-line stack");
    }
    facts.push(`- Format: PURE PROSE assigned. Measured — ${paragraphFacts("body", structure.paragraphs)}; ${structure.asterisks} asterisk(s). ${problems.length ? `FAIL: ${problems.join("; ")}.` : "PASS"}`);
  } else {
    facts.push(`- Format: no recognised format directive (${format || "none"}). Measured — ${shapeFacts}. Judge the shape yourself.`);
  }

  // Closing against the assigned directive: the question mark is mechanical, the taste
  // half (blunt, specific, an invitation) stays the gate's. Stated, not merged, for the
  // same feedback-outranks reason as the format.
  const endsQuestion = /[?]\s*["')\]]*$/.test(structure.lastSentence);
  const closingProblem =
    closing === "DIRECT QUESTION" && !endsQuestion
      ? "FAIL: DIRECT QUESTION assigned but the body's last sentence is not a question."
      : closing && closing !== "DIRECT QUESTION" && endsQuestion
        ? `FAIL: ${closing} assigned, which takes no closing question, but the body ends on one.`
        : "";
  facts.push(`- Closing: ${closing || "no directive"} assigned; the body's last sentence is "${structure.lastSentence.slice(0, 140)}" and ${endsQuestion ? "ends with a question mark" : "does not end with a question mark"}. ${closingProblem || (closing ? "PASS" : "")}`.trimEnd());

  const attribution = attributionHostFact(url);
  facts.push(`- ${attribution.fact}`);

  return { facts, violations, structure, attribution };
}

// The block the review prompt carries: stated verdicts the gate reads instead of
// re-deriving, in the shape WORD_COUNT already proved (a count asked of a model is a
// count that gets invented). The violations list is the unconditional half the server
// also enforces on the answer; a format or closing FAIL is stated for the gate to weigh
// against the Reviewer Feedback, which outranks it.
export function renderPostCodeChecks(checks) {
  const lines = [
    "Measured by code from the text under review. Never recount words, sentences, paragraphs, lists, items or hashtags, and never re-derive the host or the banned frames. A stated PASS may not be failed; a stated FAIL is a failure unless the Reviewer Feedback explicitly asks for that shape.",
    "",
    ...checks.facts,
  ];
  if (checks.violations.length) {
    lines.push(
      "",
      `The post fails ${checks.violations.length} unconditional check(s), which the server enforces whatever the verdict below says:`,
      ...checks.violations.map((v) => `- ${v}`)
    );
  } else {
    lines.push("", "No unconditional check fails.");
  }
  return lines.join("\n");
}

// A model cannot count words, so a draft a little over the budget is the budget met.
// Integer arithmetic, because 1200 * 1.1 is 1320.0000000000002 in a double. The graph's
// `parse_article` and `check_improved_draft` hold the same rule in code; a margin change
// edits all three.
export function articleWordLimit(maxWords) {
  const max = Number(maxWords);
  if (!Number.isFinite(max) || max <= 0) return 0;
  return Math.ceil((max * 11) / 10);
}

// The outline turn's prompt. Its file contents arrive as arguments because this module reads
// no prompts: the server reads them, and the test passes the real files.
export function outlinePrompt(brief, { template, structures, audiences } = {}) {
  const entry = brief && typeof brief === "object" ? brief : {};
  return fillTemplate(template, {
    TOPIC: entry.topic ?? "",
    DESCRIPTION: entry.description ?? "",
    URL: entry.url ?? "",
    MAX_WORDS: entry.max_words ?? "",
    ASSET_TYPES: entry.asset_types ?? "",
    AUDIENCE: entry.audience ?? "NONE",
    AUDIENCES: audiences ?? "",
    EXTRA_PROMPT: entry.extra_prompt ?? "",
    CONTENT: entry.content ?? "",
    STRUCTURES: structures ?? "",
  });
}

// A section line is `name — job`. The em dash is the format; the other separators are what a
// model writes when it substitutes a hyphen or a colon, and reading them costs nothing.
function splitOutlineSection(text) {
  const value = String(text ?? "").trim();
  for (const separator of ["—", "–", " - ", ": "]) {
    const at = value.indexOf(separator);
    if (at > 0) return [value.slice(0, at).trim(), value.slice(at + separator.length).trim()];
  }
  return [value, ""];
}

// A section's form is the bracket the outline prompt asks for. A form the vocabulary does not
// know is a planning miss, not a failed plan: it reads as prose, which fences nothing.
const OUTLINE_FORMS = new Set(["prose", "list", "table", "code"]);
function splitOutlineForm(text) {
  const match = /\s*\[([A-Za-z]+)\]\s*$/.exec(text);
  if (!match) return [text, "prose"];
  const form = match[1].toLowerCase();
  return [text.slice(0, match.index).trim(), OUTLINE_FORMS.has(form) ? form : "prose"];
}

// The outline answer as data. The block is the whole contract — the caller never reads model
// text — so anything that breaks the pinned form answers no options and the reason, the same
// degrade the findings and the verdict use. The counts are the format's, not a gate's: the
// approved outline binds the writer and the human, per the design.
export function parseOutline(text) {
  const answer = String(text ?? "");
  const block = /<outline>([\s\S]*?)<\/outline>/.exec(answer);
  if (!block) return { options: [], error: "the answer carries no balanced <outline> block" };
  const options = [];
  let current = null;
  for (const raw of block[1].split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (/^option\s+\d+\s*[:.]?$/i.test(line)) {
      current = { shape: "", outcome: "", sections: [] };
      options.push(current);
      continue;
    }
    if (!current) {
      return { options: [], error: `the block opens with "${line.slice(0, 40)}" before its first option` };
    }
    const field = /^(shape|outcome|sections)\s*:\s*(.*)$/i.exec(line);
    if (field) {
      const name = field[1].toLowerCase();
      if (name === "sections") continue;
      current[name] = field[2].trim();
      continue;
    }
    // Numbered is the prompt's form; a bullet is the same line with the marker a model reaches
    // for, and reading both costs one alternation.
    const section = /^(?:\d+[.)]|[-*])\s+(.+)$/.exec(line);
    if (section) {
      const [name, rest] = splitOutlineSection(section[1]);
      const [job, form] = splitOutlineForm(rest);
      if (!name || !job) {
        return { options: [], error: `a section line in option ${options.length} carries no "name — job": ${line.slice(0, 60)}` };
      }
      current.sections.push({ name, job, form });
      continue;
    }
    return { options: [], error: `the block carries a line that is not part of its form: ${line.slice(0, 60)}` };
  }
  if (!options.length) return { options: [], error: "the block lists no option" };
  if (options.length < 2 || options.length > 3) {
    return { options: [], error: `the block lists ${options.length} options; 2 or 3 are required` };
  }
  for (const [index, option] of options.entries()) {
    const label = `option ${index + 1}`;
    if (!option.shape) return { options: [], error: `${label} names no shape` };
    if (!option.outcome) return { options: [], error: `${label} states no outcome` };
    if (option.sections.length < 3 || option.sections.length > 8) {
      return { options: [], error: `${label} lists ${option.sections.length} sections; 3 to 8 are required` };
    }
  }
  return { options, error: "" };
}

// The mechanical half of a turn: where to write and whether the turn authors or
// corrects. The correction names the files already in the directory so a retry edits
// them instead of paying for a fresh read of every source.
export function articleTurnInstruction({ isIteration } = {}) {
  if (isIteration) {
    return (
      "`article.md` in this directory is the article from an earlier turn in this session. " +
      "Apply the request above to it in place - change what it names and keep the rest, " +
      "re-reading only what it names - and write it again. The server writes `sources.json`."
    );
  }
  return (
    "Write the article to `article.md` in this directory. The server writes `sources.json` " +
    "from the pages you scrape, so every fenced block has to appear verbatim on one of them. " +
    "Nothing is published from this turn; the caller fetches both files."
  );
}

// The post lane's chosen variety set, stored beside the run so the gate reads the same
// directives the drafter was given. A swept session draws a fresh set.
export const POST_DIRECTIVES_NAME = "directives.json";

// The post's one-line claim, stored beside the run so the gate can judge the title the
// studio will build from it. It is a decision, not part of the post body.
export const POST_TAKE_NAME = "take.txt";

// The post lane's variety draw. The option sets are the adapter's own prompt file, and the
// draw is code: a weight duplicates an option in the pool, the length band is a point inside
// the requested range rather than a share of the maximum, and the hook opening is the row's
// decision passed in as a value. `random` is injectable so a test can pin the draw.
export function chooseDirectives({
  variety,
  hook = "",
  hookOpening = "",
  minWords,
  maxWords,
  random = Math.random,
} = {}) {
  const section = (name) => {
    const lines = String(variety ?? "").split("\n");
    const start = lines.findIndex((line) => line.trim() === `## ${name}`);
    if (start < 0) return [];
    const options = [];
    for (let i = start + 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line.startsWith("## ")) break;
      if (!line) continue;
      const parts = line.split("|").map((part) => part.trim());
      if (parts.length !== 3) continue;
      options.push({
        weight: Math.max(1, Math.round(Number(parts[0]) || 1)),
        key: parts[1],
        text: parts[2],
      });
    }
    return options;
  };
  const group = (name) => {
    const options = section(name);
    if (!options.length) throw new Error(`linkedin_variety.md carries no ${name} options`);
    return options;
  };
  const pick = (options) => {
    const pool = [];
    for (const option of options) for (let i = 0; i < option.weight; i++) pool.push(option);
    const index = Math.min(pool.length - 1, Math.floor(random() * pool.length));
    return pool[Math.max(0, index)];
  };

  const hookId = String(hook ?? "").trim().toUpperCase();
  const opening = String(hookOpening ?? "").trim();
  const hookLine = hookId && opening ? `${hookId}: ${opening}` : "the opening shape that best fits the content";
  const format = pick(group("format"));
  const band = pick(group("length"));
  const closing = pick(group("closing"));

  const min = Number(minWords) > 0 ? Number(minWords) : 150;
  const max = Number(maxWords) > 0 ? Number(maxWords) : 200;
  const span = Math.max(0, max - min);
  const target = (fraction) => Math.round(min + span * Number(fraction));
  const length =
    `${band.key}: aim for about ${target(band.text)} words, never fewer than ${min} and never more than ${max}`;

  return {
    hook: hookLine,
    // The id is what a later turn reads back: a session whose directives carry a hook has
    // already classified, so its retries write to that hook instead of choosing again.
    hook_id: hookId,
    format: format.text,
    length: band.key,
    closing: closing.text,
    directives: [
      `- Hook — ${hookLine}.`,
      `- Format — ${format.text}.`,
      `- Length — ${length}.`,
      `- Closing — ${closing.text}. The "Source here" line and hashtags always follow the body regardless.`,
    ].join("\n"),
  };
}

// The eligibility list a hook-less row hands the writer: one line per hook, its `when` and
// its `opening`, so the choice and the shape it implies arrive in the same block.
export function renderHookList(hooks) {
  return (Array.isArray(hooks) ? hooks : [])
    .map((hook) => {
      const id = String(hook?.id ?? "").trim().toUpperCase();
      if (!id) return "";
      return `- ${id} — when: ${String(hook?.when ?? "").trim()}; open: ${String(hook?.opening ?? "").trim()}`;
    })
    .filter(Boolean)
    .join("\n");
}

// The writer's classification, read from the tag beside its post. A row that already carries
// a hook has nothing to choose; an answer that names none of the offered list is a failure
// naming the tag, never a blank the caller would write to the sheet as a decision.
export function parsePostHook(answer, { hooks = [], assigned = "" } = {}) {
  const chosen = String(assigned ?? "").trim().toUpperCase();
  if (chosen) return { hook: chosen, opening: "", error: "" };
  const offered = (Array.isArray(hooks) ? hooks : [])
    .map((hook) => ({ id: String(hook?.id ?? "").trim().toUpperCase(), opening: String(hook?.opening ?? "").trim() }))
    .filter((hook) => hook.id);
  if (!offered.length) return { hook: "", opening: "", error: "" };
  const tagged = /<hook>\s*([A-Za-z0-9_]+)\s*<\/hook>/.exec(String(answer ?? ""));
  if (!tagged) {
    return {
      hook: "",
      opening: "",
      error: `the post answer carries no <hook> tag although the brief offered ${offered.length} eligible hook(s)`,
    };
  }
  const id = tagged[1].toUpperCase();
  const entry = offered.find((hook) => hook.id === id);
  if (!entry) {
    return { hook: "", opening: "", error: `the post answer chose <hook>${id}</hook>, which the brief's hook list does not carry` };
  }
  return { hook: entry.id, opening: entry.opening, error: "" };
}

// The visual forms a brief offers, one id per line. The ids are the caller's vocabulary,
// so an unknown one is the caller's bug and is left as written for the parse to reject.
export function renderFormList(forms) {
  return (Array.isArray(forms) ? forms : [])
    .map((form) => {
      const id = String((form && typeof form === "object" ? form.id : form) ?? "").trim();
      return id ? `- ${id}` : "";
    })
    .filter(Boolean)
    .join("\n");
}

// The visual form the writer chose from its own post, read from the tag beside its hook. A
// row that already pins a form has nothing to choose; an answer off the offered list is a
// failure naming the tag, never a blank the media branch would fill with the hook default.
export function parsePostForm(answer, { forms = [], assigned = "" } = {}) {
  const chosen = String(assigned ?? "").trim().toLowerCase();
  if (chosen) return { form: chosen, error: "" };
  const offered = (Array.isArray(forms) ? forms : [])
    .map((form) => String((form && typeof form === "object" ? form.id : form) ?? "").trim().toLowerCase())
    .filter(Boolean);
  if (!offered.length) return { form: "", error: "" };
  const tagged = /<form>\s*([A-Za-z0-9_]+)\s*<\/form>/i.exec(String(answer ?? ""));
  // The form is a hint, not the post's shape: a missing tag or an id off the list means
  // no suggestion, and the studio's form stage decides. The hook stays required.
  if (!tagged) return { form: "", error: "" };
  const id = tagged[1].toLowerCase();
  if (!offered.includes(id)) return { form: "", error: "" };
  return { form: id, error: "" };
}

// The post's one-line claim, read from the tag beside the hook and the form. A missing tag
// is allowed: the studio states a take in its plan when the row carries none. The count is
// returned so the review can fail an over-long line without counting it again.
export function parsePostTake(answer) {
  const tagged = /<take>\s*([\s\S]*?)<\/take>/i.exec(String(answer ?? ""));
  const take = tagged ? tagged[1].replace(/\s+/g, " ").trim() : "";
  const words = take ? take.split(/\s+/).filter(Boolean).length : 0;
  return { take, words };
}

// The gate reads the directives the drafter was given, so a hook chosen on the draft turn
// rewrites that one directive: the review and every later turn of the session judge the
// shape the drafter actually wrote.
export function applyChosenHook(chosen, { hook = "", hookOpening = "" } = {}) {
  const base = chosen && typeof chosen === "object" ? chosen : {};
  const id = String(hook ?? "").trim().toUpperCase();
  if (!id) return { ...base };
  const opening = String(hookOpening ?? "").trim();
  if (!opening) return { ...base, hook_id: id };
  const hookLine = `${id}: ${opening}`;
  return {
    ...base,
    hook: hookLine,
    hook_id: id,
    directives: String(base.directives ?? "").replace(/^- Hook — .*$/m, `- Hook — ${hookLine}.`),
  };
}

// Whether a file exists, used to decide that a session already holds an article.
export async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}
