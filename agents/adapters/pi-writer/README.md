# Pi writer adapter

A Sympozium harness adapter that owns every model turn of the article lane and the LinkedIn post
lane. `task: "draft"` reads the pages the brief cites through the Firecrawl MCP server and writes
`article.md`. The server then derives `sources.json` from Pi's own transcript: every scrape the pod
brokered is there with its URL and the text the model received, so a fenced block is recorded when
it appears on a page and rejected when it does not. The model never writes the ledger, so it cannot
get it wrong.

The post lane is the same server with `lane: "post"`: it drafts and gates one post from the text on
the brief, with no tools, no artifacts and no source allowlist. Its prompts, its AI-speak list and
its variety option sets live in `prompts/`, and the draw is code in `session-lib`.

## Architecture

Two processes, one filesystem, one socket. `session-lib.mjs` is not in the pipeline at runtime: it
is the rule set the server and the tests call, and it writes the config files Pi reads.

```
n8n (request_article, 900 s)
  │ POST /v1/chat/completions  {task, brief, session_id, attempt, source_hosts}
  ▼
session-server.mjs  ── Node, port 8080, one serialized queue
  │  1. resolveRunDir(workDir, session_id)        → /tmp/pi-writer/runs/article-<row>/
  │  2. articlePrompt(brief)                      → prompts/*.md + fillTemplate
  │  3. articleTurnInstruction({isIteration})     → "write" or "edit in place"
  │  4. fillSourceHosts(writing.md, hosts)        → sandbox map + allowlist
  │  5. proxyEnv(hosts)                           → HTTPS_PROXY=127.0.0.1:8081
  ▼
spawn("pi", [...])   child process, cwd = the run directory
  │  --print --session-id article-<row> --session-dir /tmp/pi-sessions
  │  --no-skills --no-extensions -e builtin:mcp --provider sympozium --model <name>
  │  reads: $HOME/.pi/agent/{models.json, mcp.json, settings.json}
  │         written once at boot by agentSettings() / mcpConfig() from session-lib
  ├──► LiteLLM gateway          (egress policy: the model namespace only)
  ├──► MCP servers on 8080      (egress policy: pods labelled mcpserver)
  │      firecrawl: search / scrape / map     github: read tools only
  └──► loopback proxy on 8081   (same process; no route out of the pod)
  │
  │  writes into cwd:  article.md
  ▼ stdout (the <article> block, the verdict, the findings)
session-server.mjs
  │  6. splitArticle(stdout) → title + body                    (session-lib)
  │  7. adoptDraft(...) → the file it wrote, or its <article> block
  │  8. deriveLedger(article, transcriptPages(transcript)) → sources.json
  ▼
POST response { article: {title, text, word_count, sources, quoted, dropped} }
n8n then GET /artifacts/<session_id>/article.md|sources.json  (two names, no others)
```

Where `session-lib` touches that flow, in order:

1. **Boot** — `agentSettings()`, `mcpConfig()` and the session-id regex build the three agent
   files Pi depends on; `expiredRunDirs` and `expiredTranscripts` prune the PVC.
2. **Turn** — `resolveRunDir` (the cwd and the artifact root), `fillTemplate`, `fillSourceHosts`
   and `articleTurnInstruction` (the text Pi receives), `parseSourceHosts` (the allowlist).
3. **After the turn** — `transcriptPages` and `deriveLedger`: the ledger is the server's reading
   of what the model actually received, so a page the pod did not scrape cannot be cited.
4. **Response** — `splitArticle`, `articleWordCount`, `articleWordLimit`.

The boundary that matters: **Pi owns the prose and the files; the server owns every fact about
them.** Pi gets a prompt and a proxy and returns text; the server decides the paths, reads the
artifacts, re-reads the sources and counts the words. `session-lib` is that ownership written as
functions, so the tests exercise it without spawning Pi or binding a port.

The other turns are review or planning, not drafting:

- `task: "outline"` plans the article before it is drafted: two or three candidate indexes, each a
  shape from `prompts/article_structures.md`, a one-line outcome and three to eight named sections
  with a one-line job each. It runs `--no-tools` in the row's session, spends no lookup and writes
  nothing: the answer comes back inside one `<outline>` block, parsed into `outline.options`, and
  the caller puts the choice in front of the owner before the draft is paid for.
- `task: "audit"` judges the draft **with tools**: it reads `article.md`, the derived
  `sources.json` and the session transcript, greps for a claim it doubts and may fetch a page. The
  adapter derives the ledger first and hands it the blocks no page carries plus the URLs the
  session read, so each finding names the fix — quote that page verbatim, write it as prose, or
  cut it. It answers the review's `<output>true|false</output>` plus `<explanation>` and a
  `<findings>` list, the findings are appended to the explanation so the writer's retry carries
  them, and a draft with an unquoted block is never a pass whatever it concluded.
- `task: "review"` is the same verdict without tools, for a caller that wants only the checklist.
- `task: "aspects"` runs the aspect registry (`prompts/article_aspects.json`) over the draft and
  answers one `<findings>` block per aspect. An aspect that names a `recall` prompt takes two
  turns: the blind recall, then the comparison that receives it.
- `task: "improve"` applies findings, human feedback or an objective problem and answers the
  edited article. It may fetch (four lookups, same allowlist) for one purpose: pasting a block
  byte for byte from the page a finding names.

Audit and improve run with tools, the run directory and the source proxy, because their evidence
is the artifacts and the transcript. Review and the aspect pass run `--no-tools`: they may not
research, and the server writes the article they produce. The review and the non-reader aspects
continue the same Pi session as the draft; the reader aspect's two turns run in a fresh session
on the reviewer seat.

Derived from the maintained Pi adapter's `session-server.mjs`, which is the reference for
the session contract. The deltas:

- `--no-tools` is dropped for a draft, so Pi can search and scrape and render a manifest.
- Every article prompt lives here, not in n8n: the drafting rules, the publish gate, the four
  aspect reviewers, the improver, the aspect registry and `prompts/writing.md` are baked into
  the image. The caller sends the entry's fields, never prompt text.
- Reading is the Firecrawl MCP server (`search`, `scrape`, `map`) and nothing else: the pod's
  egress policy admits the model and the MCP servers, so `curl` has no route to the internet and
  the loopback source proxy cannot reach a page either.
- The turn is a session (`v1alpha2`) only. An article needs the session directory and
  the serialized turn; a one-shot Job is refused by name rather than half-served.
- The catalog's read tools are offered. Pi reads a `mcp.json` naming Firecrawl's (`search`,
  `scrape`, `map`) and, when the deployment sets its address, the GitHub server's read tools
  (`search_code`, `search_repositories`, `get_file_contents`, `list_branches`, `list_commits`,
  `list_tags`); the GitHub server's write tools are always hidden. `--no-extensions` stays and
  `-e builtin:mcp` loads the one extension back. The addresses are `SYMPOZIUM_GITHUB_MCP_URL`
  and `SYMPOZIUM_FIRECRAWL_MCP_URL`: the image carries no cluster names, and an unset variable
  omits that server. The prompts name Firecrawl only, because it is the one read path this pod
  is guaranteed to have.

## The post lane

```
n8n (LinkedIn Post Creator)
  │ POST /v1/chat/completions  {lane: "post", task: "draft", session_id: post-<row>, brief}
  ▼
session-server.mjs
  │  resolvePostDirectives → prompts/linkedin_variety.md, hook opening, word range
  │  postDraftPrompt       → linkedin_post_system.md + linkedin_post.md + the profile + rules/ai_speak
  ▼
spawn("pi", [--no-tools, ...])   no proxy, no MCP servers, no artifacts
  ▼
{ post: { text: "<output>…</output>", hook, form, take, directives } }

n8n then POSTs {task: "review", post: {text}} to the same session:
  postRecallPrompt  → linkedin_post_reader_recall.md + the post and the profile
  postReviewPrompt  → linkedin_post_review.md + the recall, the take and the stored directives
  ← { post: { text: "<output>true|false</output><explanation>…</explanation>",
              reader: { recall, take, findings } } }
```

The draw is a function, not a model turn: the weights duplicate an option in the pool, the length
band is a point inside `[min_words, max_words]`, and the hook opening is the row's. `directives.json`
and `take.txt` are the state the review reads instead of the drafting transcript, and a session
swept between attempts draws a new set.

The gate's mechanical checks are the server's, not the model's: `postCodeChecks` counts the body's
words, paragraphs, sentences, lists, items and hashtags, matches the banned frames and phrases by
string, classifies the URL's host, and reads the assigned format and closing keys off the stored
directives; the rendered prompt states each verdict as a fact the gate may not recount, because a
count asked of a model is a count that gets invented (measured: a 196-word body read as ~150, a
214-word body as ~310, and the same compliant text passing and failing on paragraph arithmetic the
gate re-derived each time). The unconditional failures — the word range, the source line, the
hashtag count and the banned frames — fail the answer whatever the model concluded, the same
boundary the audit draws for an unquoted block. A format or closing FAIL is stated for the gate to
weigh against the Reviewer Feedback instead, which outranks it: a human once asked for a list where
the draw said PURE PROSE (execution 17350), and an accepted post carries a two-paragraph lead the
directive's letter would fail.

## What it costs

`node:22-bookworm-slim`, `curl`, `jq`, the pinned Pi package and a pinned `helm` (about
17 MB) — roughly a tenth of the render image, which carries a browser, an encoder and a
vendored engine. `helm` is here only because the instruction validates a quoted YAML
manifest offline: `helm template` renders a chart with no cluster, which is the only
proof available inside the pod.

## The request

`POST /v1/chat/completions`, OpenAI chat shape. The fields this adapter reads:

| field | meaning |
| --- | --- |
| `lane` | `article` (default) or `post`. A post turn has only `draft` and `review`, needs a `brief`, and runs with no tools |
| `task` | `draft` (default), `outline`, `review`, `audit`, `aspects` or `improve`; the post lane serves `draft` and `review` |
| `brief` | the entry's fields: `topic`, `description`, `url`, `max_words`, `max_figures`, `asset_types`, `audience`, `role`, `extra_prompt`, `content`, `feedback`, `outline`. The post lane adds `post_type`, `min_words`, `previous_post`, `hook`, `hook_opening`, `hooks` (the eligibility list the writer chooses from when no hook is assigned), `forms` (the visual form ids it may choose from) and `form_rules` (the mapping from the post's argument to a form). The server renders the prompt from its own files |
| `article` | the draft of record for `review`, `aspects` and `improve`: `{ title, text }`. The caller resolves it, so the turn reviews exactly what the caller decided |
| `post` | the draft of record for a post `review`: `{ text }`. The caller resolves it from what it parsed |
| `findings` | the merged aspect findings for `improve`, as one text block |
| `problem` | the objective failure a retry has to fix (`OVER_BUDGET`, `MARKERS`, a source problem) |
| `messages` | a plain-text fallback for a caller that is not the article lane; its last user message is sent to Pi unchanged |
| `session_id` | the row's session; one directory per id, so a retry continues in place |
| `source_hosts` | the allowlist for an article draft (a string or array); the image default applies when absent |
| `attempt` | `> 1` means the drafting turn is a correction, even if the article was not written yet |
| `stream` | SSE chunks instead of one JSON body; an article draft only, because a review's answer is structured |

The response carries `article: { name, ledger, title, text, word_count, sources, quoted, unquoted, dropped, error }` — the counts are the server's, `unquoted` names the first line of every
fence no scraped page carried, and `error` is non-empty when the turn scraped nothing. A `review`
answer adds
`review: { pass, explanation }`; an `aspects` answer adds
`findings: [{ aspect, focus, error, text, count }]`. An `outline` answer carries
`outline: { options: [{ shape, outcome, sections: [{ name, job }] }], error }` and no `article`, and
`options` is empty with `error` naming the reason when the block did not follow the form. A drafted
article written to an approved outline is given it as `brief.outline`; the drafting and improvement
prompts state that the sections follow it, and feedback outranks it.

A post turn answers `post: { text, hook, form, take, directives }` instead of `article`. The text is always wrapped in
the tags the caller's parsers read: `<output>…</output>` for a draft, and
`<output>true|false</output><explanation>…</explanation>` for a review. A draft also returns the
directives it was given (`post.directives`) and the one-line claim it answered (`post.take`),
read from `<take>` after the `</output>` block and stripped from the text. A missing tag leaves
`take` empty: the studio states one in its plan. When the brief carries a `hooks` list and no
`hook`, the writer chooses exactly one and answers `<hook>ID</hook>` after its `</output>`
block; that tag is the `post.hook` the caller writes to the row, and an answer that names none
of the list is refused by name rather than returned blank. The chosen set is written to
`directives.json` in the run directory — the chosen hook included — and reused by every later
turn of the session, so the gate judges the shape the drafter was given and a retry does not
re-choose. When the brief carries a `forms` list, the writer answers `<form>ID</form>` beside
the hook, choosing from the argument the post makes rather than the hook's default; that tag
is `post.form`, an answer off the list is refused by name, and both tags are stripped from
`post.text`. With no `forms`, no tag is required and `post.form` is empty.

A post review is two turns in one fresh session on the reviewer seat: the recall sees the post
and the audience profile only, and the review receives that recall, the take, the resolved
directives and the rules as data from the run directory. Its answer carries
`reader: { recall, take, findings }`, and `findings` is the explanation when the post failed.

`GET /artifacts/<session_id>/article.md|sources.json` serves the two files. No other name
is reachable.

## Fields Pi receives

`MODEL_NAME`, `MODEL_BASE_URL`, `OPENAI_API_KEY`, `SYMPOZIUM_HARNESS_CONTRACT_VERSION`
(`v1alpha2`), `MODEL_MAIN_NAME` / `MODEL_REVIEWER_NAME` (the two role seats: authoring turns —
draft, outline, improve — ride the main name and judging turns — `review`, `audit`, `aspects` —
ride the reviewer name; both default to `MODEL_NAME`, the only model env the harness injects
today, and models.json registers both), `PI_WRITER_SESSION_ID` / `PI_WRITER_SESSION_DIR` / `PI_WRITER_SESSION_FILE` (what the turn's
`check-article` and the auditor resolve their transcript from), `PI_WRITER_MAX_WORDS` (the turn's
budget, which `check-article` turns into the body's count and the gate's limit, set per turn because
a session outlives the row), `PI_WRITER_THINKING` (default `minimal`, which the model needs),
and the optional `PI_WRITER_*` knobs: the context window (500000, the gateway's
`max_input_tokens`), the token cap, the compaction trigger as a percentage of that window (80) and
the kept-recent percentage (5), the idle timeout and the retry window. `SYMPOZIUM_WORKSPACE` moves
the run directory; it defaults under `/tmp`, because a session mounts the PVC there and not
`/workspace`.

## Tests

```bash
node --test 'agents/adapters/pi-writer/test/*.test.mjs'
```

The ledger tests build transcript rows and cover the derivation and its matching rule, with no network. The
server test spawns the real server with a stub `pi` on `PATH`, so the artifact route, the
proxy refusals, the correction instruction and the four task answers are exercised end to end.
