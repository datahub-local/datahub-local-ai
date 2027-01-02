# n8n workflows

> The offline guards cited below (`agents/n8n/scripts/test_*.py`) were removed on
> 2026-11-05, and the remaining ones on 2026-11-07: they asserted committed
> prompts, datasets, Code nodes and exports, so every correct edit to those files
> went red. Do not add another unit test for an n8n workflow. Each sentence below
> records what was true while a guard existed; the rule it states still stands and
> is now enforced at review and by the live run.

`agents/n8n/` is a **backup, not a source.** The `Backup N8N Workflows` flow
reads the live instance and writes here — core points `BACKUP_GITHUB_REPO_*` at
this path — and nothing reads the other way. So editing a `*.workflow.json`
changes nothing in the cluster, and the next backup run overwrites the file and
commits the revert.

The one time an export edit is legitimate is *alongside* the live apply below,
so the change is reviewable in a commit now instead of whenever the backup next
runs. Write the same value live and in the file, and match the API's key order
so the next backup regenerates the same bytes rather than a reformat — read the
order off the live node (`executeOnce` sits between `typeVersion` and
`alwaysOutputData`, not where a hand edit would put it). An export edit with no
live apply behind it is still a revert waiting to happen.

**Every workflow must have error handling before it is considered done.** A new
or edited workflow is not finished until its failure path is wired: an entry
point carries `settings.errorWorkflow`, a sub-workflow raises so its parent
reports, and no node swallows a failure that nothing downstream handles. This is
a hard requirement, not a preference — a workflow without it fails completely
silently. n8n logs no line for a failed execution (verified: a Loki query across
every n8n pod for 7 days matches nothing at `log_level: info`), so an unwired
failure is invisible in Slack, in the logs and in Prometheus at once. Thirteen of
fifteen workflows were in that state, for months.

`test_workflow_invariants.py` enforces the mechanical half of the rule, so the wiring is no
longer review-only: an entry point (a schedule, webhook or form trigger) must set
`settings.errorWorkflow`, a workflow that only a parent workflow calls must leave it unset — or
one failure posts twice — an error handler must set none, and the target must be a workflow in
the repository, must be **active**, and must itself carry an error trigger. What remains review
is the judgement the triggers cannot see: whether a workflow belongs in the category its triggers
put it in, and what a manual-only workflow's failures are worth, since n8n does not invoke an
error workflow for a manual execution. When adding a workflow, state in the PR which of the three
categories it is and how its failure surfaces.

**A workflow edit is not done until it is tidy.** Two halves, and only the first is
automatable. `agents/n8n/scripts/test_workflow_invariants.py` held the objective part
until it was removed with the other export tests (2026-11-07), parametrized over every
export: both copies of the graph agree, node names are unique and
non-empty, no node is left with no connection in either direction, no two nodes share a
position, every literal `$('node')` reference resolves, every literal
`executeWorkflow`/`errorWorkflow` target is a workflow the repository has, and no `main`
edge lands on an input index the target node does not have. Each of those has bitten: a
rename left `file_webhook`'s 404 branch reading `$('Set Vars1')` for months,
a graph edit left the LinkedIn image approval's rejection edge dangling, and
`if_raster`'s never-authored output was wired to a one-input `noOp` at index 2
(`visual_studio`, found 2026-10-15) — n8n pads the inputs a node was not given with `[]`,
so that node ran, read input 0, found nothing and emitted nothing, which took the whole
chain with it: `merge_branches` never fired, `set_result` never ran, the studio answered
with no items at all, and the caller's run ended `success` with no fallback and no error.
An edge onto an input that does not exist is silent in every direction. The
judgement half is yours: node names that read the same way as their neighbours, grouping,
stickies and what a note says. Spacing is no longer judgement: `tidy_workflow.py` below
owns it. Tidy the export *and* the live instance: apply, read back, and diff (above),
because a tidy export that nothing applied is a tidy file and an untidy graph.

**Tidy is one command, and it runs before the apply.** `agents/n8n/scripts/tidy_workflow.py`
lays every node out on n8n's own grid — 96 px boxes, 224 px columns, 192 px rows, snapped
to 16 — stacks disconnected components, reserves a lane for an edge that skips a column,
reverses AI sub-node edges so a model or tool sits beside the agent it serves, and moves a
sticky with the nodes it covers. With no flag it is a check and exits non-zero on a file
whose positions are not that layout, so a hand-dragged node cannot reach live. `--write`
rewrites both copies of the graph, and `--changes` merges exactly those positions into the
`apply_workflow_changes.py` spec, which is the apply that makes them real:

```
python3 agents/n8n/scripts/tidy_workflow.py agents/n8n/workflows/*.workflow.json
python3 agents/n8n/scripts/tidy_workflow.py --write --changes /tmp/tidy.json \
    agents/n8n/workflows/<name>.workflow.json
```

The layout is generated, not authored, and that is the trade for a rule that can be
checked. It is deliberately not a CI gate: the export is the 02:00 backup's output, so a
nightly backup of an untidied live graph would fail CI every morning, and the fix belongs
to the live graph.

**Always ask before applying workflow changes to the live instance.** Editing
the JSON here is cheap and reviewable; writing it back is not. `PUT
/api/v1/workflows/{id}` replaces the nodes and connections of a running
automation that may be mid-execution, it carries no `active` field so a trigger
can come back deactivated, and the export in git may be older than the live
version. Show the diff, ask, and only then apply — reading each workflow live
and writing back the changed fields, never posting a whole exported body.

`scripts/apply_workflow_changes.py` is that apply step, and the reason it
exists is the same one `reseed_memory.py` exists for in `agents/sympozium/`: a
source edit that nothing reconciles is not done when it is merged. It reads each
workflow live, sets only the named fields, prints the plan, and writes on
`--apply` and not before. `--print-pod-overrides` emits its own pod spec with
the key wired from the secret, so the payload can never drift from the file
being run.

It is deliberately **generic — do not write a second one.** A change is
`--set 'node:field=value'` (dotted paths reach into `parameters`),
`--set-setting 'field=value'` for `settings.errorWorkflow` and its neighbours,
and `--changes file.json` for a batch across many workflows. `--workflow` takes
an id or an exact name. It re-reads after the PUT to confirm each field landed,
and re-activates the workflow if `active` flipped, since the PUT carries no
`active` field.

`--create file.json` is the one documented exception to "never post a whole
exported body": a workflow that does not exist yet cannot be edited, and an
export edit with no create behind it is a revert waiting for the next backup. It
POSTs the body once, keyed by name, writes by default (`--dry-run` prints the
plan), prints the new id, and leaves an existing same-named workflow untouched so
a re-run after a partial apply is safe. Only `name`/`nodes`/`connections`/
`settings` are read from the body. Everything after creation goes back through
the field-level path. Two mechanical notes for running it: the pod has no copy of
the script or the export, so `kubectl cp` them in (an `exec -i` stdin stream
drops past ~8 KB, which silently truncates a `--changes` file), and the pod dies
on `sleep` — recreate it rather than trusting an existing `n8n-apply`.

**A probe workflow created active cannot be deleted until it is deactivated**, and
the refusal names the reason: `DELETE /api/v1/workflows/{id}` answers `409 Cannot
delete a published workflow. Unpublish it before deleting.` — `POST
/api/v1/workflows/{id}/deactivate`, then `DELETE`, then read the id back to
confirm it is gone. Measured 2026-10-16 deleting a temporary read probe, and the
first attempt left it live because the delete was the only step that failed.
Measured again 2026-10-18 on the article probe: the `deactivate` answered `200` and
the `DELETE` immediately after **still** answered `409` while the object already read
`active: false, activeVersionId: null` — the retry a second later answered `200` and
the read-back `404`. So treat the pair as "deactivate, delete, retry the delete",
not as one attempt each.

**The public API cannot fire a manual trigger.** `POST
/api/v1/workflows/{id}/test-runs` is the *evaluation* runner ("The workflow must
contain a configured evaluation trigger") and there is no execute endpoint, so a
workflow whose only triggers are a `manualTrigger` and a `scheduleTrigger` is
started from the UI or by a temporary webhook workflow that calls it with
`executeWorkflow` — the shape every live verification here has used. The full
public API surface is readable from the running instance:
`GET /api/v1/openapi.yml` (YAML, ~870 KB).

**The API accepts no `settings.binaryMode`, on `POST` or on `PUT`** — the field is
UI-only, so a create body copied from an export that carries it lands without it,
and `--set-setting binaryMode=separate` reports `MISMATCH` because the value is
read back from the response. Measured 2026-10-15 on `Article Creator`: `POST`
stored `{executionOrder, callerPolicy, timeSavedMode, availableInMCP}` from a body
naming five, and the `PUT` that followed changed nothing. The `Visual Studio` and
`LinkedIn Post Creator` exports carry it because both were edited in the UI; a
workflow created through the API does not, and a create body should leave it out
rather than promise a setting the API will drop.

**An API-created Google Sheets write node needs `columns.schema`, which the UI
supplies and the API does not.** With `mappingMode: defineBelow` and a `value`
map, the node throws `columns.schema is required when columns.mappingMode is
defineBelow` before writing anything. `Content Board Curator` failed its first
two scheduled runs on exactly that (14174 and 14322, the latter caught by the
error workflow), so `append_article_queue` had never written a row. Build the
schema from the sheet header — every column, `removed: false` only for the ones
an update writes, plus `row_number` (`readOnly`; `removed: true` on append) —
and `test_content_board_curator.py` now fails on a write node without one.

**The UI is a writer the API cannot mirror, so the nightly backup is the only
reconciler.** Two directions, both measured on the 2026-10-17 backup, which
rewrote eight exports after the workflows were opened in the editor:

- **The UI drops a parameter that holds its default.** `search_hn`/`search_feeds`
  lost `method: "GET"` and `Article Creator`'s two `toolWorkflow` nodes lost
  `source: "database"` and `options: {}`. Nothing changed behaviour — those are the
  defaults — but an offline test that asserts the *field* fails while the node is
  correct, which is how `test_content_research.py` broke. Assert the effective
  value (`search.get("method", "GET") == "GET"`), not its presence.
- **The UI adds `settings.binaryMode`**, which no API write can produce or remove
  (above). A workflow edited in the editor therefore reads as drift against its
  export until the next backup, and `--set-setting` cannot close it.

So an export is the backup's output, not a body to be hand-edited back: after a
UI session the export is behind live until 02:00, and a test that pins a
UI-owned field pins something the editor may rewrite at any time.

Pair every change with `--require-edge 'src>dst'`. A change is argued from the
graph — "these two nodes sit downstream of a per-item stream" — and the graph
is exactly what may have moved since; a mismatch aborts before writing. This is
not hypothetical: the fan-out below was reasoned about correctly in a node
`notes` string that had been false in every committed version of the export.

The API is reachable **in-cluster only**: the public host routes `/api/` through
oauth2-proxy, which an API key does not satisfy. The key is
`security/n8n-root` → `N8N_API_KEY`; mount it into a pod rather than reading it
into a shell.

Eight structural things worth knowing before editing an export:

- **Every export carries its nodes twice**, at the top level and inside
  `activeVersion`. Edit both or the file is self-inconsistent.
- **`settings.errorWorkflow` is per workflow and there is no instance-wide
  default** — verified against `@n8n/config` in the running image, no such env
  var exists. A workflow without it fails silently. The target must also be
  **active**: n8n logs `Calling Error Workflow for "<wf>". Workflow "<id>" is not
  active and cannot be executed` and the failure goes unreported (hit 2026-09-28,
  Visual Studio's error path, which looked wired and did nothing until the handler
  was activated).
- **n8n does not invoke `settings.errorWorkflow` for a manual execution**, so a manual
  test that fails is silent — no notice, no row update, and nothing in the logs at info
  level. Read off the running image: `execution-lifecycle-hooks.js` guards the call with
  `if (!isManualMode && !suppressErrorWorkflow && fullRunData.status !== 'success' && …)`,
  and `isManualMode` is `this.mode === 'manual'`. The consequence is measurable:
  `Article Content Writer Error` (`33uWLrAzZMm4SOP8`) is active, is named by the entry
  point's `settings.errorWorkflow`, and has **never** run — because every entry-point
  execution so far has been started from the editor. A failure path is therefore only
  exercised by a *triggered* run: drive one through a temporary webhook probe, and read
  the execution list rather than waiting for Slack.
- **Entry points notify, sub-workflows raise.** A workflow a schedule, webhook
  or form starts sets `errorWorkflow`, because nothing upstream could report for
  it. A workflow only ever called by a parent leaves it unset, so the error
  propagates and the parent reports once with its own context; setting it on both
  notifies twice for one failure. An error handler never sets it — it would
  trigger itself. Derive which is which from the `executeWorkflow` call graph,
  not from the trigger nodes present: two workflows here carry an
  `executeWorkflowTrigger` that nothing calls.
- **`onError: continueRegularOutput` makes a failure invisible to every alerting
  path** — the execution reports success, no error workflow fires, and the
  Prometheus histogram records `status="success"`. Use it only where a downstream
  node actually handles the empty result, and say where in a node `notes`.
  Worse for anyone branching on it: for a non-AI node n8n does **not** add
  `json.error` — it forwards the node's *input* unchanged
  (`workflow-execute.js`, `handleNodeExecutionError`, `nodeSuccessData =
  [executionData.data.main[0]]`), so an `IF` on `!($json.error)` takes the
  success branch on failure. Branch on a marker only the success path sets, or
  have the node report the failure as data (`ExecuteCommand` and the Puppeteer
  node handle `continueOnFail` themselves and *do* set `json.error`; the puppeteer
  script's own `catch` is the reliable place). Hit 2026-09-28. Note the mode: that
  is `continueRegularOutput`, which forwards the input. **`continueErrorOutput` is
  the opposite** — it puts the failure on a second output with `json.error` set
  (`{message, name, stack}`, measured with a probe 2026-10-18), which is the mode
  to use when a thrown failure has to be reported.
- **A node past `typeVersion` 4.1 re-runs its operation once per input item**,
  so a read node's cost is the size of the stream reaching it, not one call.
  (Sheets is explicit about it: `read.operation.ts` does `let length = 1; if
  (nodeVersion > 4.1) length = items.length;`.) Two chained Sheets reads on the
  Content Feed Curator's per-candidate stream therefore issued N and then N×L
  `spreadsheets.values.get` calls against a 60/min quota, and failed every run
  with a non-trivial candidate pool. `executeOnce` on each is the fix and takes
  it to two calls; reordering does not, because the second read still fans out
  over the first one's rows. It was safe to set because the consumer pulls both
  tabs with `$('node').all()` rather than consuming the stream — check that
  before setting it, or the change is a correctness bug rather than a saving.
  The same trap hit `Content Board Curator` on 2026-10-19: four open issues made
  a 198-row `article_queue` read come back as 792 items (execution 14349), and
  `executeOnce` on `read_article_queue` took it to 202. Its dedupe used a Set, so
  no duplicate row was appended, but the ceiling saw every stale row four times.
  Note this bug is invisible in the export: nothing records a node's effective
  input cardinality, so it is read off the connection graph or not at all. A
  node `notes` claiming otherwise is the same second-copy-of-a-decision problem
  as a comment beside a value, and drifted the same way.
- **A sub-workflow's response is its last node's *last run*, so a caller cannot receive two
  branches' items from one call.** `Visual Studio` answers with one item per asset branch —
  `merge_branches` is a Merge v3 whose append mode runs once per arriving branch, so `set_result`
  runs per branch and each item's `ASSETS` holds one asset. Two of them exist in the studio's own
  execution, and the caller sees **one**: the other branch's item never leaves the sub-workflow.
  Measured 2026-10-17 on the article flow — the studio authored and rendered both assets
  (execution 13722, `svg_wide` stored at `visual-studio/13722-svg_wide.svg`) while the caller
  received a single asset (execution 13720) and the publish gate reported `svg_wide=MISSING`. The
  fix is one call per type (`split_pending_types` in the article flow fans the pending set out to
  one item per type, and the studio call reads `$json.ASSET_TYPE`), not a caller that reads more
  items: there is nothing more to read. A Merge cannot express the join either — append runs per
  input and `combine` merges fields rather than listing items — so a multi-type caller is a
  per-type caller.
- **Splitting the items is not enough: `Execute Sub-workflow` defaults to `mode: once` and folds
  them back into a single execution.** Fanning out gave *two items into one call*, and the
  studio's `normalize_input` reads `$input.first()`, so the second type was never authored.
  Measured 2026-11-09 on the article flow (execution 16209, row 3): `split_pending_types` emitted
  `image_wide,svg_wide`, one studio execution (16225) arrived with both trigger items,
  `parse_registry` shaped one branch, and the gate reported `svg_wide=MISSING` — the same
  notice the 2026-10-17 fix was supposed to end. The node needs `mode: each` (one execution per
  item); it is a parameter on the node, not a second node. That run also showed the retry cost of
  a static pending set: four rounds re-authored `image_wide` four times, so the split drops types
  already `APPROVED`/`COMMITTED` before it fans out.
- **`$('node').first()` does not mean output 0: it means *the output the graph connects that
  node to*, resolved by walking upstream from the reading node.** `execute_author` carries
  `continueErrorOutput`, and on 2026-10-25 its error output was wired into `agent_result` so a
  failed authoring reaches the asset as `ERROR`; that one edge made every `$('execute_author')`
  read resolve to output **1**, which is empty on success — `getNodeConnectionIndexes` returns
  the first connection it meets while scanning `agent_result`'s inputs, and stamping
  `sourceIndex` from it. `prepare_stills` then threw `Cannot read properties of undefined
  (reading 'json')` **after** the asset had rendered and stored (execution 14997, 4.6 MB mp4 at
  `visual-studio/14997-animation_linkedin_video.mp4`), the caller `LinkedIn Post Sharing` died
  with it (14981), and the reads wrapped in `try/catch` silently recorded an empty `STORYBOARD`
  and `CONFORMED` on the asset. Pin the output (`first(0)`) wherever the answer that matters is
  the success one, and treat a `first()`/`all()` with no argument as a graph dependency that a
  rewire can change under you — `test_visual_studio_graph.py` now fails on an unpinned read.
- **A hand-edited node timeout is an outage of whatever that node was watching.** `Probe
  Balances` in `EnableBanking Consent Watch` was set to **`60`** on the live instance on
  2026-10-26 12:02 — taken for 60 s, it is 60 ms — and the 12:02 retry answered `timeout of
  60ms exceeded` while the 12:00 run had answered `30000ms exceeded`. Two things followed: the
  watch could never reach the `BANK_FAULT` branch, so the bank's real failure posted nothing,
  and the export sat at `30000` until the nightly backup would have written the typo back into
  git. The probe is `120000` now, which is the point: measured the same day, Openbank answers
  the balances call with `400 ASPSP_ERROR` after **13.1 s and 16.6 s**, and a 30 s window
  closed before the answer did. `test_finance_consent_workflows.py` holds the floor.
- **An agent's tool node must implement `execute`, and the obvious node does not.** n8n's v3
  agent hands a tool call to the workflow engine, which runs the node through its own executor,
  so a tool node carrying only `supplyData` fails on **every** call with `The node
  "@n8n/n8n-nodes-langchain.toolHttpRequest" has a "supplyData" method but no "execute" method.`
  — while connecting cleanly, publishing cleanly and appearing in the editor's own catalog. Hit
  2026-10-16 in `Article Creator`: two `toolHttpRequest` tools were wired, the model did call
  them (`search_web` ×2, `check_feeds` ×1), every call died, the agent's final text came back
  empty and the draft returned `EMPTY_DRAFT` — and the failure is invisible in the export, which
  shows a connected tool. Read the usable set off the image, not the catalog:
  `grep -L "async execute" .../n8n-nodes-langchain/dist/nodes/tools/*/*.node.js` lists the ones
  that cannot run. `toolWorkflow` (v2), `toolWikipedia`, `toolSearXng`, `toolSerpApi`,
  `toolCode`, `toolThink` and `toolVectorStore` implement both. It is also the reason an HTTP
  lookup belongs in a workflow called as a tool, which additionally hands the model a shaped
  result instead of a raw API payload. `test_workflow_invariants.py` now asserts the type of
  every `ai_tool` source in every export, so the next one fails offline rather than at the model.
- **A rule the gate enforces must be satisfiable by the rules the drafter
  follows.** `LinkedIn Post Creator` drafts text and then reviews it in the same
  execution against the AI-speak list *plus* the row's `EXTRA_PROMPT`, retrying a
  rejection from scratch. On 2026-09-30 that made one article unpublishable: row 58
  is about an agent *harness*, `harness` was on the banned AI-speak list, and the
  drafting rules at the same time require naming the technology from the source —
  so no draft could satisfy both, and five drafts ended in
  `MAX_RETRIES_EXCEEDED` (execution 11728, via 11726). The same word had been
  accepted days earlier with 7 and 8 uses (executions 11311, 11317), so the gate's
  verdict on a legitimate technical term was a coin flip. A banned-word list must
  ban a word in its *hype* usage and allow it where it names the subject; that rule
  lives in **two** files that have to change together —
  `agents/adapters/pi-writer/prompts/linkedin_post_rules.md` for the drafter and
  `linkedin_post_review.md` for the gate — and a retry carries the gate's own
  `<explanation>` into the next prompt so a rejection for the same reason cannot
  repeat. Both are in the writer adapter's image now, so a wording fix ships with
  the image rather than on push; the two copies cannot drift because they are the
  same directory.
- **The post session is the article, not the sheet row.** `session_id` was
  `post-<ROW_NUMBER>`, and row numbers move: expiring rows deletes them, so the next
  admit shifts every later row up. On 2026-11-11 row 31 held the agentic-debt article
  at 10:30 and the Postgres article at 18:26, and the evening post inherited the
  morning's `directives.json` (ARCHITECTURE opening) while its own row carried
  `HOOK=MISCONCEPTION`; the gate passed it because it checks the stored directives.
  The id is now an FNV-1a hash of the URL, so a retry of the same article continues
  its session and a different article draws fresh directives. It also removes the
  `ROW_NUMBER` requirement, which is what a manual test of the sub-workflow tripped on.
- **The gate reads the draft before the source URL is rendered.** `parse_llm_output`
  substituted the row's URL into the source line in place, and `build_review_request`
  sent that same text to `pi-writer`, whose rules require the exact placeholder
  `Source here: SOME_URL` — so every draft was rejected for the URL the graph had
  just written, and the run ended `MAX_RETRIES_EXCEEDED` on that reason each time
  (2026-11-11). The node now returns both forms: `review_text` with the line reset
  to the placeholder, which `build_review_request` sends, and `result` with the URL
  rendered, which `set_output` publishes. A new consumer of the post text has to
  pick the field it wants; the adapter still owns the rule, the graph owns the URL.
- **The subject owns the judgment; the source owns the work.** `LinkedIn Post
  Creator` is handed a third-party article and told to write from the poster's
  expertise, so a first fix that only asked it to *name* the company failed: on
  2026-10-12 a Spotify engineering post still drafted as "I built two [Portal]
  AiKA Modes" and "a Java monorepo I was working in", with Spotify named in the
  same paragraph (execution 13154, row 71). Naming a product and claiming its
  work are independent, and three other rules push the other way — L5 "from your
  own experience", L14 "confident because you build these systems daily", L35
  "whatever the post presents as experience belongs to that subject" — so the
  split has to be stated in those rules and not only in the attribution one. The
  pair is `agents/adapters/pi-writer/prompts/linkedin_post_rules.md` (drafter) and
  `linkedin_post_review.md` (gate), one directory in the writer image. The composer
  is not affected: it is briefed with the post text and renders it impersonally,
  which is why the video can read truer than the post it came from. The rule is now
  host-aware: `alvsanand.com` is the subject's own site, where first person may claim
  the work; every other host keeps the third-party reading, and the gate rejects
  "my rule"/"my finding" about their analysis. Both prompts receive the URL through
  the same `{{ URL }}` fill, so the host test cannot drift between them. On 2026-11-21
  the gate let the mirror image through: a post about Shopify's CDC pipeline opened
  "Kai Waehner splits truth … three systems" and claimed the article's condition as
  "My one condition" (execution 17350, row 48 — and the retry wrote it correctly as
  "Shopify replaced…"/"Kai Waehner's own condition"). So the rule now says which side
  owns what: the work belongs to the organisation that runs the system, its parts keep
  the roles the piece assigns them, and the author is named only for what they claim
  themselves; a piece that is the author's own argument may still name the author as
  its subject, and the gate's banned first-person forms now include "my condition",
  "my claim" and "my take".
- **The examples are the slop source, and a one-line stack is the other failure.**
  The `MISCONCEPTION` sample taught the opener "A common misconception is that…" and
  the shared-experience sample taught "Curious how other teams…", and both came back
  verbatim. They are now banned by name in `linkedin_post_rules.md` and checked by
  `linkedin_post_review.md`, and `ai_speak.md` lists the opening frames with the rest
  of the robotic scaffolding. Separately, a human rejected a draft whose body was a
  stack of one-line paragraphs ("hard to read", execution 16563) and the retry fixed
  it only because the feedback said so; the shape is now the rule, so readability does
  not depend on the next reviewer noticing. On 2026-11-14 a human rejected the same
  shape again, and the `PUNCHY` option was still written as "several very short
  paragraphs, at least two of them a single sentence": the directive asked for the
  failure. The default is now a **list body** — a one-to-two-sentence lead, exactly one
  list of three or four one-line items marked `-` (or `1.` for NUMBERED LIST), and a
  two-to-three-sentence close, with no second list, no nesting and no bold. `PURE PROSE`
  keeps the paragraph shape: three or four paragraphs, two to three sentences each,
  never two single-sentence paragraphs in a row. The format weights are 3 for the list
  body, 1 for `PURE PROSE` and 1 for `NUMBERED LIST`, so a list is the usual body: on
  2026-11-21 a draw of `PURE PROSE` went to a human who asked for the list instead
  (execution 17350), which is a preference the pool should already express. Both halves
  of the gate count the shape, because a directive that asks for one-liners and a rule
  that forbids them is the loop that produced this twice.
- **A `PUT` edits the draft; only publishing changes what runs, and publishing
  validates every node.** Adding the animated-media branch left live's top-level
  graph at 40 nodes while `activeVersion` still held 29 — the schedule would have
  kept running the old graph, and the backup would have committed that asymmetry,
  which the "nodes twice" rule above and the tests that read both copies then
  fail on. Publishing a draft takes a deactivate/activate cycle (`POST /activate`
  on an already-active workflow is a 400), and activation re-validates the graph:
  with four new Slack nodes missing `credentials.slackApi` it answered `Cannot
  publish workflow: 4 nodes have configuration issues`, and the workflow was left
  **deactivated** — so an activation attempt on a live workflow is an outage until
  it succeeds. Hit 2026-10-02: cloning a node's parameters is not cloning the
  node, and the tests caught that only after the fix was written. So after any
  apply that adds or removes nodes: re-read `activeVersion`, re-activate, confirm
  `active`, and diff the export against live afterwards.

- **An export's `jsCode` is a string, so a line break in the file is `\n` and a `\n` inside a JS string is `\\n` — write the pair where the single belongs and the node is a syntax error.** Nothing offline catches it: the JSON is still valid, the diff still reads as two lines, and every textual assertion still passes. n8n parses the node only when a run reaches it, so the whole node fails for every run, and the apply ships it silently. Hit on 2026-10-16 adding the still-type branch to `build_author_brief`: `\n` landed between `stillPlanLine` and `stillSceneLine`, live took it, and every agent-authored asset would have failed. `agents/n8n/scripts/test_code_nodes_parse.py` now parses every Code node with `node --check` inside an async wrapper (a top-level `return` is legal there and illegal in a plain script), and the `agents/n8n` CI job installs node for it. Check a jsCode edit by executing it, not by reading it.

- **Every model node waits 120 s, because the gateway's failover outlasts the client's default.** `lmChatOpenAi`'s `options.timeout` defaults to **60000 ms** (`LmChatOpenAi.node.js`, applied both to the undici dispatcher and to the LangChain client), and the gateway is LiteLLM with a fallback chain: a primary that stalls is not a failed call, because the gateway waits on it and then fails over, so the client has to outlast the whole failover or it abandons the call during it and reports a timeout the gateway never made. Hit 2026-10-18: `check_article_llm` answered `litellm.Timeout: Timeout passed=30.0` and the run died with the failover still in flight. Every model node still in this repository sets `options.timeout: 120000`, swept over every export's both copies — a per-file assertion would be one copy of the rule per workflow and a new workflow would be silently exempt. Neither the credential nor the instance carries a timeout, so it lives on each node. Note the node's own `maxRetries` multiplies with it (5 × 120 s is twelve minutes for one hung node), and the gateway's per-attempt timeout is a `datahub-local-core` LiteLLM setting — the tighter of the two, and not in this repository.

## Visual Studio

One workflow turns a source text into visual assets, driven by the type registry
`agents/n8n/datasets/visual_types.json`. Adding a type is a change to that file, not a
branch in the graph — but the file reaches the run through `download_registry`, i.e.
`DownloadTemplate` reading `BACKUP_GITHUB_REPO_*` on `main`, so a type is live only once it is
pushed: an applied enum without the pushed dataset answers `unknown asset type: <id>` (measured
2026-11-17, run 16947). Sixteen types: `image` (authored by the Gemini image model, png),
`image_wide` (the same raster at 16:9), `animation` (authored by the composer agent, mp4),
`animation_linkedin` (authored by the composer agent, gif, inside LinkedIn's GIF cap),
`poster_gif` (authored by the composer agent, gif, pinned to `poster`),
`animation_linkedin_video` (authored by the composer agent, mp4, at the feed's 4:5 aspect),
`tiles` (authored by the composer agent, a looping tiled pattern drawn by a seeded walk, mp4
at the feed's aspect; a pattern is not a sequence, so it declares no per-scene floor),
`tiles_wide` (the same loop at 16:9), `svg` (authored by the composer agent, a self-contained
animated SVG), `svg_wide` (the same
animated SVG at 16:9), `sketch` (authored by the composer agent, a hand-drawn diagram whose
strokes draw themselves on, mp4 at 16:9; one drawing, so no per-scene floor and no intro
scene), `sketch_svg` (the same drawing as a self-contained animated SVG at 16:9), `figure`
(the composer's static SVG at 16:9 for one section brief), `deck` (authored by the composer
agent, a self-contained HTML
presentation that the same run also renders to mp4), `launch_card` (authored by the
composer agent, a still png at the announcement frame) and `og_image` (authored by the
composer agent, a still png at 1200x630 for a link preview). A type declares its `brandKind`
(`diagrammatic` or `photographic`), its output format and the frame the composer is briefed
to produce, and it may declare the `form` it means — the studio honours a type's form ahead
of the caller's `FORCE`, because choosing the type is choosing its shape (`svg_wide` is the
article's diagram, so it pins `diagram`; a type that declares none takes the caller's
`FORCE`, and with neither the composer chooses). No animated type declares a `holdSeconds`,
because a frozen final frame is the cheap-motion tell the framework names, and a still type
declares no clip at all — no `durationSeconds`, no `secondsPerScene`.

**The frame is the type's data, in both halves of the raster branch.** `aspect` is what the
composer is briefed to author, and for a raster it must also reach the image request and the
prompt that directs it — it did neither until 2026-10-17: `generate_image` hardcoded
`aspect_ratio: "4:5"` and the director, told nothing, invented "landscape 3:2" for a type
declaring 16:9, so the model composed one shape and the API cropped it to another. Now
`aspect_ratio` is `$('if_raster').all()[$itemIndex].json.ASPECT` (the chain node emits only
`{text}`, so the item's own field is not reachable from `$json` and `$itemIndex` is the
pairing), and `download_raster_prompt` passes `ASPECT` to `prompts/visual_raster.md`, which
composes to it. A caller that wants a different frame picks a type; the wide pair exists
because an article is read on a screen and the LinkedIn types are 4:5 for their feed.

**An artifact's container is the type's, and the runtime conforms it after the render.** A
type declares `aspect`, `budget.viewport`, `durationSeconds` and `frames`; the composer's brief
states them and nothing made the delivered file match them — measured on run 13762
(2026-10-17), a `tiles_wide` request for 16:9 / 1280 / 12 s / 360 frames came back as
`ffprobe` **1080×1350, 30 fps, 90 frames, 3.000 s** while the record's `WIDTH 1280` /
`HEIGHT 720` / `FRAME_COUNT 360` / `DURATION_MS 12000` asserted the request, so the record
described a file nobody had. `hyperframes render` has **no flag for an arbitrary frame**
(v0.8.195's `--resolution` only picks a fixed preset that is an integer multiple of the
composition), so the composition's own `data-width` is the frame and a wrong one can only be
conformed afterwards. The session therefore probes the engine's output with `ffprobe` and,
when the frame, rate or length differ, re-encodes **before** the stills — `scale=W:H:force_original_aspect_ratio=increase`
then `crop=W:H`, because a declared frame means *filled* and an aspect mismatch is covered and
cropped rather than letterboxed, and `-t <declared seconds>`, which trims and never extends: a
held last frame is the frozen tail the motion rules forbid, so a short render is delivered short
and reported. `mp4` used to return `null` from `transcodeArgs` — the one kind every video type
uses was the one kind never conformed. The note rides back on the response and onto the asset
(`CONFORMED`, `AUTHORED_FRAME`, `SHORT`), so `WIDTH`/`HEIGHT`/`FRAME_COUNT`/`DURATION_MS`
describe the declared container *because the artifact now is it*, and a drift is readable from
the record instead of hidden inside the bytes. A render that already matches pays no second
encode, and a conformance that cannot run is a note with `fit: unknown` rather than a lost
asset.

**A render is checked before it is looked at, and the gate is the engine's, not a prompt.** After
the authoring turn the adapter runs `hyperframes check --json --at-transitions` against the run
directory and returns the envelope as `check` on the asset beside the stills. Its flags are the
installed binary's: 0.9.1 rejects `--no-cache` and `--budget` with `Unknown flag: --cache`
(measured 2026-11-22 in the deployed pod), so the gate would have reported "did not run" on every
clip before it ran once. `--timeout=45000` replaces the 10 s render-ready default. `check.ran ===
false` is `MOTION_GATE: absent`, never clean: for an mp4/gif/webp the workflow raises
`Xcheck-absent`, for an svg or png it records the absence because the engine cannot check that
medium. Errors are severity 1, a layout/motion/contrast warning severity 2, and a finding keeps its
`fixHint` so the correction turn gets the engine's own instruction.

**The copy budget is measured, not prompted.** Four craft warnings are findings: `line_unread`,
`text_below_floor`, `dead_stretch`, `first_frame_empty`. On `lips-60` — the 31 s clip a human
cancelled for "too much text" — the live check reported six `line_unread` lines (`"Watch it, or
trust a ghost" (6 words) is on screen 1.27 s, under its 1.72 s floor`) and `100 text elements under
the 28 px floor`, while `film_silent` is ignored because a silent clip is not a visual defect. The
budget was a rule in `visual_scene.md` and a sentence in the critic prompt; it is now a
measurement the correction turn can act on.

**A human retry is a requirement the copy budget and the closing-scene rule cannot overrule.**
Execution 17575 (2026-11-22) is the case: the owner asked for the conclusion and the Source
on one closing frame, and for the two middle slides to state their points. The composer did
both — merged the close and added "So nobody notices." and "No dual write." — and the critic
removed all three, calling the new lines over budget and quoting `visual_scene.md`'s Source
rule to fade the conclusion out. The clip shipped with the request reverted, so the owner
reported that nothing had been done. Both files now say a line the person's feedback asks
for, and one added because the feedback says a scene does not make its point, stays; the
critic cuts a label or simplifies the scene instead, and the Source shares its frame with a
requested conclusion. The graph carries that feedback as `HUMAN_FEEDBACK` across review
turns: `review_feedback` used to overwrite the same field with the critic's findings, so
from the first correction turn the composer no longer saw the person at all. The exception
is narrow on purpose: the person's feedback is the only thing that outranks those rules,
and it names the line or the point it wants.

**Motion is one decode pass.** `freezedetect=n=0.003:d=0.5,blackdetect=d=0.1:pix_th=0.02:pic_th=0.99`
gives freeze and black spans and `scdet=threshold=10` gives cuts (`lavfi.scd.time`). The black
threshold is 2%, not the 10% default: at 10% the dark brand surface of `lips-60` reports seven
"black" spans that are the background, while 2% reports none on both real clips and still catches a
synthetic true-black second. Only three spans become findings: black at frame 0 (severity 1), any
other black span of 0.3 s or more (severity 2), and a freeze that reaches the end of the clip
(severity 2). A mid-clip hold is not a finding: the motion rules let a scene hold long enough to
read, and the 17510 session's clip has many 0.5-1.3 s holds.

**The critic is a ledger, not a verdict.** `parse_verdict` carries findings across turns by id,
with severity and a `seen` count. The critic is shown the open ids and answers `resolved` plus the
findings it still sees; an id it neither resolves nor re-reports stays open, because silence is not
a fix. A finding `seen` twice survived a correction, so it is `stalled` and does not spend another
turn. Since 2026-11-29 a finding also carries the critic's `quote` — the on-screen copy verbatim,
or the geometry's elements in one line — and the quote is the ledger's stronger identity: the critic
rewords `what` and renumbers stills between rounds, so a fresh finding whose quote matches an open
one is that finding repeated (`seen` rises, no new id, no new round) instead of the fresh defect a
reword used to invent. Measured on the 20 executions before it (2026-11-21 → 26): 44 correction
rounds, a mean of 2.2 an execution over the 18 that reached a review, one stray stroke split into
three ids across three stills (17702), and a loop arrow
reworded three times while staying one defect (17958). The quote rides to the composer inside
`FINDINGS_TEXT`, so the correction fixes the line the critic saw rather than guessing at it.
An unreadable answer — no object, `verdict: unread`, or no usable verdict and no findings — is
`VERDICT: unread` with `NEEDS_REVIEW: true`, never a pass; the spec already said this and the code
defaulted to `ok`. `RETRY` is `seen === 1` within the cycle bound, for check findings too: a
deterministic error that persists after a correction is not retried until the budget is gone. This
is 17510's shape: two runs, three corrections each, six findings still open at the end of the
first, the same connector defect at the end of the second, and both assets reported `COMPLETE`.

**The critic is one vision call, and it must be able to see.** `glm-5.3-flash` receives the
stills and the brief — the reviewer seat since 2026-11-29, when the roles were set stack-wide
(deepseek-v4.1-flash authors, it has 3× the quota; glm-5.3-flash reviews; the gateway does
provider fallback, so workflows carry no cross-seat retry). Before that the critic was
`minimax-m3` with `glm-5.3-flash` as the retry. `if_critique_failed` still retries once, now
the same model, when the call errors or answers empty, before `parse_verdict` reads anything.
Vision support is pinned to the exact name and is measured: `glm-5.3`
answered `400 model features vision not support`, and `hy4-preview` dropped the image and answered
`""`; a 200 with no content is the shape every non-vision model takes on a still, which is why an
unread answer is now `needs_review` rather than a pass. `glm-5.3-flash` is the vision-capable
variant — the gateway's `model_info` says `supports_vision: true` — but until 2026-11-29 it had
only ever been measured in the retry slot [UNVERIFIED as primary critic until the next asset
runs]. The node allows 600 s because four stills
took 102 s on the first live call (2026-10-17), and it carries `onError: continueRegularOutput` so
a critic that cannot answer does not fail the asset. An animated SVG's still is captured after its
entrances with `--virtual-time-budget` (3,886 bytes at t=0 against 8,011 once a 3 s entrance ran),
and a capture counts only when it wrote bytes.

**A correction is ordered and the human sees what survived.** `review_feedback` lists the open
findings by severity with their ids, and the LinkedIn approval prints `This render still has N open
finding(s)` with one `- F1 severity 1: ...` line each, or `could not be reviewed` when the ledger is
empty and the review was unread. Approving still posts it; the difference is that nobody is shown a
`fix` asset as one the review passed. The measured cost of not having this: 17510 spent 80 minutes,
one human retry, and a cancel on a render whose defects the critic had already named twice.

**The review judges the story before the pixels.** The critic reads the person's requirements
first, then the approved plan, then each scene's one takeaway, the order of the beats, attention and
metaphor, and only then geometry, arrows, legibility, copy, fit, fidelity and brand. A finding that
removes a line the person required is invalid, whatever style rule it cites; the close carries the
conclusion and the Source together. The composer's `STORYBOARD` and the approved `PLAN` are part of
the critic's evidence, so a technically clean scene that does not make its point is a finding. The
17579/17587 rounds are the gate: the critic asked for the Source alone and a fade before the Source
after the person had asked for both, and the human rejected both renders.

**The reader is a second ledger, not a second opinion.** Comprehension is checked by a cold
reader, not by the critic. It is two stateless calls with no composer session: a recall that
sees only the artifact — the plan's on-screen lines in play order, or the stills — and answers
what it understood, and a text-only comparison that gets that recall, the take, the profile and
the person's requirements and returns findings. The take is the post's claim: the writer answers
`<take>` beside `<hook>`/`<form>`, the post creator writes `TAKE` only after the post text is
approved, and the studio uses it for the title scene; a request without one makes the composer
state it in the plan. Every content scene now carries a required meaning line as its title (a
figure or a number is never alone), the title is subject + take, and the close is the take's
outcome + Source.

The reader keeps its own `R*` ledger and its own bound (`READER_CYCLES`, default 3, 1–5),
separate from the craft critic's three. Both critics read the same render and the correction
turn carries the union; an id neither resolved nor re-reported stays open, a finding seen twice
stops spending a turn, and a bound ends in `NEEDS_REVIEW` with the loop, the profile, the recall
and the comparison in the approval. The plan gate runs the same two turns on the chosen plan and
shares the single revision. The writer lanes use the same reader: the post review runs recall +
review in a fresh session on the reviewer seat, and the article `reader` aspect does the same on
the draft; the automatic article lane stays one authoring turn. The prompts are
`visual_review_reader_recall.md` / `_compare.md`, `linkedin_post_reader_recall.md` and
`article_aspect_reader*.md`.

**Stills follow the cuts, when there are any.** The clip's own cut structure from `scdet` gives
scene intervals; each contributes a still at its midpoint, with frames straddling the cut when the
cap allows. The real 17510 clip is one continuous animation: `select=gt(scene,0.3)` selects zero
frames, so the fallback is a uniform grid of `ceil(duration/2.5)` samples (8 to 12), which is one
still per 2.5 s instead of the old eight across 30 s. `SCENES_SEEN`/`SCENES_COVERED` record which
path ran; a missing still is still absent rather than the previous turn's frame, and the settled
frame is always one of them. **A standalone SVG has no cut detector but does have a timeline**, so
its `begin` values are read and sampled the same way: one midpoint per scene plus the settled
frame. The quarters that took a 24 s six-scene artifact at 6/12/18/24 s (18531) never showed two of
its scenes, so the fan whose heads landed in the gap between two boxes and the four heads stacked
on one point were judged by a human instead of the critic.
A clip also carries one **contact sheet** at 1 frame per second, sent
before the detailed stills: it answers what plays between them for one image instead of thirty
full stills (which would cost about 64k prompt tokens and dilute the call). The 12 s
`sketch-16955` sheet shows a near-empty transition at t=2 s that no settled still contained; the
31 s `lips-60` sheet shows the `0` counter and the two-sentence closing frame. Geometry and copy
are still judged on the detailed stills, because the sheet's tiles are 213 px wide and their small
text is not reliably readable.

**A correction turn keeps the container the request declared, and a still is of the turn it
judges.** Both came out of run 13785 (2026-10-17), a `tiles_wide` request whose registry entry
says 16:9 / viewport 1280 / 12 s / 360 frames / 30 fps. The review loop's items are built from
the asset (`agent_result` → `prepare_stills` → `parse_verdict` → `review_feedback`), and the asset
carried none of `ASPECT`/`VIEWPORT`/`FRAMES`/`DURATION_SECONDS`, so `build_author_brief`'s four
silent defaults fired at once and **both** correction turns were asked for 1080×1350 / 3 s / 24
frames / 8 fps. The composer authored what it was told and the conformance delivered it exactly
(rate resampled 30 → 8) — so the critic, handed that degraded brief, named the *correct* 16:9
composition as the defect, and because an asset's object key is per run and per type
(`visual-studio/<run>-<type>.mp4`) turn 0's right artifact was overwritten as well. The
declaration now rides on the asset beside what was delivered (`WIDTH`/`HEIGHT`/`FRAME_COUNT`/
`DURATION_MS`), and `build_author_brief` refuses an item that carries none, naming the missing
field, because a plausible default is indistinguishable from the caller's request once the run
has produced an artifact; `parse_registry` completes the container for a type that declares no
length (the launch card) from its own budget, so every real type satisfies that requirement. The
raster half never had this defect: its frame comes from `if_raster`, not from the item in hand.
Separately, the settled-frame still is sought at one frame interval of the **served** rate (the
conformance's declared rate, not the `ffprobe` taken before it), and a capture counts as a still
only when it wrote bytes: at 8 fps the old fixed `-sseof -0.1` exited 0 and wrote nothing, so
turns 1 and 2 both reported four stills and served turn 0's `review-final.jpg` under that name
while the review prompt tells the critic to judge geometry on the last still. A still that was
not produced is now removed-first and absent from `stills`, so the review judges one frame fewer
rather than the wrong turn's frame, and never fails the asset.

**Authoring is a plan turn, then one composer turn.** For an agent type the workflow first
asks the same `pi-render` session for a **plan** (`task: "plan"`, no tools, nothing
written): form, subject, the take the opening states, one move of the argument per scene
with its line, device, motion and transition, the close (the post's own point and Source)
and the arc. A scene per figure is a recital of the article, not its argument — since
2026-11-30 a sequence's plan carries three to five content scenes and the figures ride in
the scene whose claim they prove; the form picker (`prompts/visual_forms.md`) and the plan
critic (`prompts/visual_review_plan.md`) state the same rule, so a pinned `data` form is
refused when the numbers are only evidence. A text critic,
`prompts/visual_review_plan.md`, reviews it against the post, the content and the person's
feedback before any render; a failed plan is revised once, and a plan still failing after
that renders with its findings on the asset. Only an approved plan reaches the authoring
turn, which authors the HyperFrames composition and renders it in one turn. A correction
turn (`REVIEW_ROUND > 0`) skips the plan gate: the composition and the feedback are the
plan. The composer's report is kept on the asset as `STORYBOARD`; the approved plan is
`PLAN`, and the review gets both.
The workflow
never sees the composition markup, only the rendered file; the composer's own report is
kept on the asset as `STORYBOARD` in the run record, so a bad visual is diagnosable.

**A plan is a sequence or one page, and the caller names which.** The plan turn carries
`mode: "sequence" | "ambient"`; a request with none is `sequence`, so every caller that
predates the mode is unchanged. The workflow derives it, never the model: `FORMAT` html, a
declared `SCENES`, the `story` form, or — with no form chosen — a type declaring
`introScene` is `sequence`; a chosen one-frame form is one scene whatever the type says, and
everything else is `ambient`. Execution 19216 showed why the form card must say what a
one-scene composition is: a `poster` picked for a 30 s video shipped a dense page with only a
sheen moving. An ambient plan's `scenes` are the parts of one page — no
transition, no opening title scene and no closing slide, and `close` is the page's last
line — and a part answered as `beat` is read as `part`. `build_author_brief` records
`PLAN_MODE` and `build_plan_brief`/`build_plans_brief` derive it again, because the form
stage may choose `story` on an ambient type. `visual_types.json` does not move: a type's
`introScene` already declares which it is.

**A one-page figure is read, not watched.** The ambient mode fixes the plan's shape; the page's
grammar is prompt rules, because a reader gives a figure two or three seconds and never serves it
after that. `prompts/visual_scene.md` and `prompts/visual_forms.md` require the text to be placed and
readable within two seconds and never to move, the content itself to keep moving for the whole length
(arrows travelling, a graph drawing, a mechanism cycling), at most 25 words besides labels and the
Source, and no deck chrome (part numbers, a category eyebrow, viewfinder corners, a footer verdict) —
`visual_motion_rules.md` scopes "nothing fully stops" and the camera move to the content for a
one-page artifact. The three critics enforce the same
rules on the plan and the stills. The published alt no longer names the asset: a lead image's alt is
the article title, a figure's is its section heading. Measured on the two posts published before this:
`run-your-first-sympozium-agent-with-kubectl` settled its last informational element at 3.6 s under a
14 s full-canvas drift, and `choosing-between-dbt-v1-and-dbt-v2` printed `01/02/03`, viewfinder
corners, a 9 s scan and a verdict footer, re-rendering the table above it.

**A type with no form gets its shape from options, and its storyboard from options.**
`animation_linkedin_video`, `animation`, `animation_linkedin`, `svg`, `launch_card` and
`deck` declare no form, so on a first authoring turn their shape is chosen before the plan:
`if_needs_form` is true when `REVIEW_ROUND === 0`, no plan is approved or exhausted, the
type declares no `form`, and `FORCE` is `auto`. `build_forms_brief` asks the same session
for the form stage (`task: "forms"`, no tools): two or three options, each `{id, form, why,
sketch}`, where `form` is an id from `prompts/visual_forms.md` and `why`/`sketch` are one
line each. `review_forms` is a text critic on `prompts/visual_review_forms.md` — the plan
rubric plus "does this shape carry what the post announces?" — on `glm-5.3-flash`, the
reviewer seat every other critic uses, through the same gateway as the plan critic, with a
300 s timeout and `neverError`; it answers `{"choice":"<id>","why":"..."}`.
`parse_form_choice` records the options as `FORM_OPTIONS`, the chosen id as
`FORM_CHOICE` and the form as `FORM`.

**The critic recommends; the person picks.** `if_form_options` branches on a non-empty
`FORM`: `notify_form_options` builds the card's text, listing each candidate with
its reason and marking the critic's pick `(recommended)`, and `FORM_CHOICES` — the
candidates in recommendation-first order, padded to three from the vocabulary when the
composer returned fewer. `pick_form` is the same `sendAndWait` card the retry lanes use
(`responseType: customForm`, one *Pick the form* button, six-hour `limitWaitTime`): its
radio options are expressions over `FORM_CHOICES` and its `defaultValue` is the
recommendation, so the form opens with the recommended shape selected and offers only
the three candidates. `parse_form_submission` reads the submitted option as a form id and
records `HUMAN_FORM`; a timeout passes the input item through with no `data`, so `FORM`
stays the recommendation and the run records `FORM_TIMEOUT=true`. A pick outside the
composer's candidates clears `FORM_CHOICE`, so the approval falls back to the form name
rather than naming an option it did not use. Both continue at
`if_plan_options_start`, so an unattended lane never blocks on the card.

A wait-node form link was tried first and dropped: its URL is only usable as
`$execution.resumeFormUrl` (a hand-built `/form-waiting/<id>` renders "invalid token"), and
the owner asked for the button the retry lanes already provide.

**The options say what to show.** The post lane passes the article markdown from
`download_content` as `SOURCE` beside the post text. Each form option carries a `focus`
naming a section, feature or measurement from that source in its own words; the options
differ in what they show, not only in shape. The card lists each option's focus and why,
and the chosen focus rides as `CONTENT_FOCUS` to the plan stage, which writes every
storyboard to it; the approval names it. The last Genie render (18389) is the evidence: it
told the post's bottleneck argument because the studio had never seen the article's "Your
entire migration in one place" section.

The chosen form then buys storyboards: `build_plans_brief` asks for `task: "plans"` with
that `form`, and the composer returns two or three options, each `{id, plan}` using the
existing plan schema. Each option is validated through `parsePlan`, and one that plans
another form is rejected by name rather than used. `review_plans` is a second text critic on
`prompts/visual_review_plans.md`, whose rubric is the plan critic's (the person's
requirements, the arc, one idea per scene, the close and its Source, the metaphor,
standalone, fidelity). `parse_plan_choice` records `PLAN_OPTIONS` and `PLAN_CHOICE`, sets
`PLAN` to the chosen storyboard and `PLAN_APPROVED=true`, so the chosen plan goes straight
to `build_author_brief` and `execute_author` without the single-plan revision loop.

The form stage is skipped for a type that declares its form (`svg_wide` → `diagram`,
`poster_gif` → `poster`, `tiles*` → `tiles`, `figure` → `diagram`, `sketch*` → `sketch`, `og_image` → `og_image`)
and for a pinned `FORCE`, but both still buy storyboards: `if_needs_form`'s false branch
goes to `if_plan_options_start`, true on a first authoring turn with a fixed form (`FORM`
non-empty or `FORCE` not `auto`), which starts `build_plans_brief` with that form. The
single-plan path (`build_plan_brief` → `execute_plan` → `review_plan` and its one retry)
remains the fallback when a stage cannot decide, through `if_needs_plan`. A correction
turn, an approved plan or an exhausted plan skips the plan gate and goes straight to
authoring. So the article's `svg_wide`/`figure` diagrams get multiple storyboards with
their declared form, and the form stage still never runs for them.

**A retry keeps the form and focus it had.** A human retry corrects the asset it rejected,
not the brief, so the retry cards carry a `Form` choice: *Keep the current form and focus*
(the default) or *Choose a new form or focus*. Keeping passes the rejected asset's `FORM` as
`FORCE` and its `CONTENT_FOCUS` beside it; the studio skips the form card and the
plan-options stage writes storyboards for the same form and focus, which is what
`if_plan_options_start` already does for a pin. Choosing clears both, so the form stage
runs and offers candidates. A first authoring turn sends neither and behaves as before.
The post lane reads the previous asset from `check_animation_result` and sends the pair
through `build_retry_feedback`; an asset that never reached a form falls back to the row's
`FORM_PIN`. The article lane records `FORM`/`CONTENT_FOCUS` on each asset in `split_assets`,
and `split_pending_types` pins the matching slot from the previous round. The evidence is post lane 18400: studio 18405 chose `story` for the bottleneck
argument, retry 18449 re-ran the form stage and re-offered the shape, and 18460 was waiting
at `pick_form` for the next one, so every correction cost a form click and let the shape
drift.

**A stage that cannot decide falls back, and says so.** An unreadable composer answer, a
critic that names no valid option, or an answer whose every option is invalid leaves the
first valid option as the result and sets `OPTIONS_FALLBACK=true`; the media approval names
the form, the plan and the fallback. A fallback is not a review failure: `NEEDS_REVIEW` stays
the review's own state, so a reviewed render that merely fell back is not reported as
unreviewed. With no valid option at all the stage cannot run, and the graph takes the
existing single-plan path instead of blocking the render; the asset still records
`OPTIONS_FALLBACK` and the approval names it. This mirrors `parse_verdict`: a stage that
could not decide is never reported as a clean decision, and the chosen form, plan, options,
human pick, timeout and fallback all ride on the asset beside `PLAN`/`STORYBOARD`
(`FORM_OPTIONS`, `FORM_CHOICE`, `PLAN_OPTIONS`, `PLAN_CHOICE`, `OPTIONS_FALLBACK`,
`HUMAN_FORM`, `FORM_TIMEOUT`).

**A session is article-scoped, and its compaction is what bounds it.** `STUDIO_SESSION_ID`
is `lips-<hash(URL)>`, so every form, plan and authoring turn for the same article appends
to one Pi session; the form and plan turns use that same session even though they need none
of its history. On 2026-12-02 the Genie session `lips-f9spkk` reached 380k cached input
tokens; the plan turn returned one token with `stopReason: length`, Pi printed nothing and
the studio reported `Pi returned an empty response`. Pi's own reserve is 16k, which leaves
no room for this model's output cap, so the render adapter writes the same `settings.json`
compaction the writer uses: enabled at 80% of the declared window, keeping 5% recent, with
the reserve floored at the model's output cap plus a margin. LiteLLM serves 500000 input
and 131072 output and now sets its `max_tokens` to their sum (631072); the render model
declares that total, so compaction triggers at ~484k. The turn that failed at 380209 did so
with compaction off and a 384000 proxy total, leaving no room for the answer. A retry after
an asset that never rendered starts a fresh session (`lips-…-r<execution>`); a rejected render keeps its session so the composer edits the
composition the person saw. `execute_plan`'s error output feeds `parse_plan`, so a
failed plan turn becomes `PLAN_ERROR` and is reviewed and retried rather than ending the
studio run silently, and `execute_visual_studio` carries `alwaysOutputData` so a studio that
returns nothing reaches `check_animation_result` and the retry card instead of ending the
parent run `success`.

**A boolean gate is a `boolean` operator, not `string/notEmpty`.** Every IF node that
carries a plan or option bound (`if_needs_form`, `if_plan_options_start`, `if_needs_plan`,
`if_form_options`, `if_plan_options`, `if_plan_ok`, `if_plan_retry`) reads expressions such as
`$json.PLAN_APPROVED === true`; with `string/notEmpty` the expression's `false` becomes the
string `"false"`, which is non-empty, so every gate took its true branch. On 2026-11-25 that
made `if_plan_ok` send a rejected plan to `build_author_brief` and `if_needs_plan` ask for
another plan, 33 times in a row; the parent `LinkedIn Post Sharing` hit its one-hour
`executionTimeout` at 22:20 and canceled Visual Studio 17859 mid-plan, leaving row 49
`WAITING_APPROVAL`. The fix is `boolean:true` on the expression, which a real boolean `false`
fails; the poster probe on 2026-11-26 (execution 17920) is the run that confirmed it. A
`string` comparison would need `{{ $json.PLAN_APPROVED ? 'true' : 'false' }}` equals `"true"`,
because the IF node stringifies its left value before the operator sees it.
There is no typed content spec and no markup template: the old `spec_markup`/`spec_raster`/
`spec_service` branches, the browser frame capture and the render service are all gone.
The `image` type stays on Gemini — a different medium, not a fallback for an animation.
A `deck` run returns two assets from that one turn: the deck (`out.html`) and its paired
video (`out.mp4`), fetched by `fetch_paired_artifact` and emitted as `deck` +
`deck_video`.

**A still is the render's last frame, and that is measured, not assumed.** `launch_card`
is the one agent-authored raster, and its artifact is the **final** frame of the
composition the composer renders: the session's `png` transcode is
`ffmpeg -sseof -0.1 -frames:v 1` (`agents/adapters/pi-render/session-lib.mjs`,
`transcodeArgs`). It was the *first* frame until the type's first live run, which is
exactly the trap: an authored composition animates its subjects in, so frame 1 of the
real card (run 13581) was **4,107 bytes and exactly one colour** — a blank page — while
its final frame was **251,865 bytes and 12,257 colours** with content in every row band.
No brief wording fixes that reliably: the framework's motion rules ask for entrances and
a model will write them, so the artifact must not depend on the composer's timing. The
still brief therefore names the final frame and forbids only what would break it —
nothing may leave, dim or hide before the end — and the animated branch is not used for a
`png` type at all. A `SCENES` count on the still type becomes the card's parts within the
one frame rather than a sequence. So the studio holds two different stills and they are
not the same medium: `image` is Gemini's raster, `launch_card` is a frame the composer
composed. `openspec/changes/archive/2026-10-16-add-launch-card-type/` is the record.

**When a launch card, and when something else.** A launch card announces **a thing we
ship** — a product, a feature, an integration, a release — and it is the one visual whose
subject is our own work rather than someone else's article. Its form, `launch`, is the
only place the card's parts are defined: one brand lockup, one status badge, a headline
with its supporting line, the feature set as a few short chips, a window of the product's
own interface with the working part accented, and one call to action. Reach for it when
the reader's next act is to click, download or try. Everything else is one of the other
types: an `image` when the visual is *about an article* — an infographic of its facts, or
an art-directed photographic frame, never exact lettering or an interface, both of which
`prompts/visual_raster.md` forbids outright — an `animation` or `animation_linkedin_video`
when the idea needs time (a sequence, a flow, a build-up), `animation_linkedin` for the
same thing as a looping image inside the platform's pixel cap, `svg` for something small,
sharp and vector, and `deck` when the argument has chapters. No hook defaults to `launch`:
the registry classifies articles someone else wrote and is in no position to announce our
product, so the form is reached by `FORCE=launch` (or by the composer's own choice under
`auto`, since every brief carries the vocabulary). A **paged carousel** — a LinkedIn
document post of N slides — is not this type and is not built: it needs a new format, an
authoring path the composer cannot take (it writes HTML, not a PDF) and a publish path the
installed LinkedIn node cannot take either; the timed equivalent is already `SCENES` on an
animated type.

**An `og_image` is a link-preview card, not a poster.** `og_image` is the composer's still
png at 1200x630 (aspect `1200:630`, viewport 1200), and it pins the `og_image` form so the composer
cannot substitute `poster` or `launch`: the caller's article title is the main text,
centred on the canvas and sized to fill the frame, with at most one supporting line and one
small line carrying the caller's article URL or blog domain (alvsanand.com); legible at
600 px wide, with no Source line, no date, no footer and no chips; at most 3 text blocks
and 20 words in all (the total includes the title), with no headline other than the
caller's article title. The card is the article's link-preview image only, never the
article's lead, hero or main body picture: the article's body hero and section figures
remain its explanatory visuals. The studio
takes `TITLE` and `URL` (the article URL or the blog domain) from the caller and refuses
an `og_image` request that carries no `TITLE` or no `URL`, naming the missing field. The
brief for an `og_image` carries only the article title, the derived domain line, the style,
the frame, the brand block and reviewer feedback; it carries no article body, no Source
line, no motion rules and no other form's definition. The still brief's plan line names no
card parts: the form vocabulary owns them, and `og_image` is a form the pi-render adapter's
`PLAN_FORMS` must carry before the plan-options stage can read a plan for it; that half
ships with the adapter image.

**Arrows are composed, not computed.** An arrow is geometry the composer writes like any
other element: it places the line and the head in the document it authors, and the critic's
arrow item is what checks them. There is no `connectors.json`, no staged connector helper and
no `data-hf-connectors` status. The helper existed to make 17510's nine undrawn connectors
unrepresentable, but it moved a visual decision into code and a diagram SVG has no DOM to run
it in — 18531 answered its declaration check with hand-placed geometry and a `data-connectors`
label that nothing drew. The failure it guarded is the critic's: a head in empty space, a
shaft and a head on different axes, four heads on one point are all visible in a still, and
since a standalone SVG samples one still per scene, the critic now sees every scene it is
asked to judge.

**The composer's guide is sandbox facts; the brief is the work.**
`agents/adapters/pi-render/prompts/authoring.md` states only what the brief cannot and the
framework does not: the working directory, `hyperframes` on `PATH`, the skills path, the
vendored GSAP, no network, how to run the render, and that the composer
cannot see images.
It must not regain a method section, a composition-contract restatement or a review
checklist: the framework's own skills own the contract and `hyperframes lint`/`check` are
the automated gate. The **brief carries the motion grammar**, from the one committed copy
`agents/n8n/prompts/visual_motion_rules.md`, which `download_visual_rules` →
`visual_rules` fetches the way `brand.json` is; changing the grammar is a prompt-file
change, live on push, and it is not restated in the workflow. The brief also carries the
request's `FEEDBACK` (a reviewer's correction) and `EXTRA_PROMPT` (the caller's free
direction) verbatim, appended last, so a rejection reaches the composer on the next turn.
It also carries `prompts/visual_scene.md` for every scene-bearing type, whose rule is that
the composition summarises the content and every claim and number on screen traces to a
sentence in it. The same file owns the copy budget: a scene is read once, on a phone, in
the ten seconds it holds, so one line of six words, up to three labels of one or two words
and one figure, with no eyebrow, legend, caption or closing line on top unless the brief's
feedback asks for one — a scene that needs more is two scenes. The budget is measured, not aspirational: the 2026-11-20
LinkedIn clip (`lips-60`) ran seven scenes in 31 seconds carrying up to a dozen labels
plus an eyebrow and a verdict line each, about four seconds a scene, which is no time to
read any of it. `prompts/visual_review_composition.md` gives the critic the content rule
and the copy budget, and its geometry pass names shapes, not only glyphs — a shape on
another shape, a label on a shape it does not belong to, a connector through a box it does
not connect — because "anything printed on top of anything else" left an overlap between
two cards or panels to inference. Arrows get their own item, because a well-drawn arrow
can still be wrong: it exists only between two shapes already on screen — both ends on a
drawn shape, never an implied one or space where a box was meant to be — and it appears
only once both are there, so an arrow drawn before its boxes have arrived is the same
defect seen in an earlier still. A head in empty space, a line that stops short of its
box, a reversed direction, or a link the sequence needs and never draws (owner,
2026-11-21). Several arrows into one shape land at distinct points along its edge: a fan
that converges on one point is a knot, not a relationship (18531, 2026-12-01).
The image **installs the engine from `package.json` and takes its contract from the
binary**: the composer runs `hyperframes docs compositions|data-attributes|gsap|rendering`
(and `troubleshooting` when a render fails), and `docker build` asserts those topics exist at
the pinned release. It vendors `@hyperframes/shader-transitions` from the same release. There
is no fetched skill tree: upstream retired and consolidated its skills at v0.8.185, which
broke the build's fetch-and-assert step, and a repository layout is not something this
adapter should depend on. The npm package is the only upstream artifact here, so it moves
only when a bump is accepted; the guide names only topics the build asserts, and
`test/dockerfile.test.mjs` fails offline if the two disagree. Motion craft, the one thing
the binary does not carry, comes from `agents/n8n/prompts/visual_motion_rules.md` via the
brief.
Its egress policy admits 443, so the session reaches the registry at author time (verified
`raw.githubusercontent.com` → 200 from the session pod, 2026-10-11); the vendored
primitives remain the always-available effects surface.

**The brand is one committed document.** `agents/n8n/datasets/brand.json` is the only copy
of the palette and typefaces; every surface that describes a look reads it — the authoring
brief, the raster prompt and the type registry — and `agents/n8n/scripts/test_brand.py`
fails on a colour or a typeface that appears anywhere else. The workflow fetches it once
(`download_brand` → `brand_tokens`), which resolves the requested scheme and hands the
composer a `{{ BRAND }}` text block and the raster prompt the `photographic.artDirection`.
A `diagrammatic` asset uses the brand's dark or light scheme; a `photographic` one is
described by the art direction instead, and the raster prompt keeps both modes. The tokens
are extracted from the site repository (`mkdocs.yml`, `docs/stylesheets/extra.css`);
re-sync with `BRAND_REPO=... python agents/n8n/scripts/extract_brand.py`, which is a
byte-identical no-op when the site is unchanged.

**Three triggers, one contract.** An `executeWorkflowTrigger` (sub-workflow call),
`POST /webhook/visual-studio`, and a form all take `CONTENT` (required), `SOURCE`
(optional article markdown; the post lane passes it so the form options can choose what to
show), `ASSET_TYPES` (comma-separated; blank means the registry's `default_types`; over
`max_types_per_request` is reported as skipped, never silently dropped), `FEEDBACK`,
`FORCE`, `SCENES` (an optional scene count; blank leaves the count to the composer's own
storyboard), `EXTRA_PROMPT` (optional free text appended to the brief after the
content and the rules), `SESSION_ID` (optional; see *A session is a thread*), `TITLE`
(the article title for an `og_image`) and `URL` (the article URL or blog domain for an
`og_image`). The studio reads no caller state: everything it needs arrives on the trigger,
it writes nothing to a DataTable, and the rendered asset goes to object storage.

**A session is a thread, and a named one is an edit.** `SESSION_ID` is durable state, not
just an address: the adapter spawns Pi with `--session-id` against a PVC-backed transcript
directory, and `runs/<id>/` persists, so a turn that reuses an id continues the same
transcript and directory. `build_author_brief` uses the caller's `SESSION_ID` verbatim and
falls back to `<type>-<run id>` when it is blank, which keeps a first authoring isolated.
Whether a turn authors or edits is **only** the adapter's call: it checks for `index.html`
(or `out.svg`/`out.html` for those types) and picks the instruction, so a caller that names
a swept session degrades to a first authoring instead of editing nothing, and a caller that
names a brand-new one is not told to keep a composition that does not exist. The brief
itself never claims one — it did until 2026-10-14, inferring a continuation from
`SESSION_ID` alone, which contradicted the adapter for exactly those two cases: run 13356
named an empty `manga-cncf` and the brief said "apply the change below to it and keep
everything else", while the adapter said first authoring, and the composer reported a
restructure of a composition that was never there.
State expires: the session server sweeps `runs/<id>/` and `pi-sessions/*_<id>.jsonl` older
than `PI_RENDER_SESSION_TTL_DAYS` (default 7, matching the prune window below; `0` disables)
on startup and throttled after each turn, never the session in flight.
`openspec/changes/add-visual-studio-iteration/` is the record.

**FORCE and STYLE.** `FORCE` is `auto | diagram | story | data | poster | code | chart | timeline | quote | ui | manga | retro | launch | tiles | sketch | og_image`;
`auto` lets the composer choose the form, anything else pins it, and a forced form is honoured or
reported, never silently replaced. The vocabulary is one committed file, `prompts/visual_forms.md`,
fetched by the studio (into the brief) and by the curator (into the judge prompt as `{{ FORMS }}`),
so the judge that overrides a hook's default and the composer that builds it read the same
definitions, but the **enum** is duplicated into the graph and the adapter, so adding a form is a
registry, graph and adapter change, not a prompt push: `normalize_input`'s `const FORCES`,
`notify_form_options`/`parse_form_submission`'s `const VOCAB` and the pi-render adapter's
`PLAN_FORMS` must carry the new name. Nothing offline asserts that any
more (the tests that did were removed with the rest on 2026-11-07), so a missed copy is caught only
at run time — where it is at least loud: `normalize_input` refuses a `FORCE` its enum lacks, naming
the value. `STYLE` names a brand scheme (`dark | light`). `FORCE`
is validated in `normalize_input`, which is where a fixed enum belongs; `STYLE` is resolved
and validated in `brand_tokens`, because the scheme names are data in `brand.json` and a
hardcoded default would be a second copy of that decision. An unknown value in either
fails loudly, naming it.

**A sketch is authored, not drawn by a library.** `rough.js`, Excalidraw's renderer and GSAP's
`DrawSVGPlugin` are all absent: `vendor/` holds core `gsap.min.js` only, and nothing may be loaded
from a CDN at render time. So the `sketch` look is two authored techniques the composer already has
— a wobble that is a seeded, index-derived offset on an authored path (the motion rules' own rule
for a handmade feel), and a draw-on that is `stroke-dasharray` = path length against a
`stroke-dashoffset` animated to zero, staggered in reading order. Roughening with a blur or
displacement filter is rejected: the screenshot-capture render pays for it and the review judges a
blurred drawing. `sketch` and `sketch_svg` both keep the brand palette and typeface, so the
hand-drawn read comes from geometry and no sketch typeface is added to `brand.json` or the image.

**Creating it on a fresh instance**, in order:

    # 1. the workflow itself (--create prints the new id)
    export N8N_URL=http://datahub-local-core-automation-n8n.automation.svc.cluster.local
    export N8N_API_KEY=...          # mount security/n8n-root; do not read it into a shell
    OV=$(python3 scripts/apply_workflow_changes.py --print-pod-overrides)
    kubectl -n security run n8n-apply --restart=Never --image=python:3.12-alpine \
      --override-type=strategic --overrides="$OV" --command -- sleep 7200
    kubectl -n security cp scripts/apply_workflow_changes.py n8n-apply:/tmp/s.py
    kubectl -n security cp workflows/visual_studio.workflow.json n8n-apply:/tmp/vs.json
    kubectl -n security exec n8n-apply -- python3 /tmp/s.py --create /tmp/vs.json

    # 2. every later edit is field-level and guarded by the graph
    kubectl -n security exec n8n-apply -- python3 /tmp/s.py --workflow 'Visual Studio' \
      --require-edge 'parse_registry>if_agent' --set 'some_node:field=value' --apply

    # 4. and the handler it points at, which must be active to fire
    kubectl -n security exec n8n-apply -- python3 /tmp/s.py --create /tmp/vse.json
    curl -X POST -H "X-N8N-API-KEY: $N8N_API_KEY" "$N8N_URL/api/v1/workflows/<id>/activate"

**The composer is a Sympozium `HarnessSession`, not a core service.**
`sympozium_pi_render` (template `pi-render-session.yaml`) in `agents/sympozium/` runs the
`agents/adapters/pi-render/` image. A session Deployment honours
`AgentRuntime.spec.resources` where a Job's agent container is hardcoded to 1 GiB. It is
kept running (no `idleTimeout`), its PVC is **pre-created at 8 GiB** because the
controller's fixed 1 GiB claim is below the engine's 1024 MiB disk gate, and two additive
NetworkPolicies give n8n ingress on 8080 and the session egress to LiteLLM on 4000.
`PI_RENDER_URL` on the n8n deployment points at the session's own Service
(`datahub-local-ai-pi-render-api.automation.svc:8080`). The session server returns Pi's
report, not the file, so the artifact is a second request: the authoring
`POST /v1/chat/completions` carries a run-scoped `session_id` and an output `format`, the
turn runs in `<workspace>/runs/<session_id>/`, and `GET /artifacts/<session_id>/out.<ext>`
serves it (validated; traversal refused). The requested format is produced after the engine
render with the image's `ffmpeg` — `animation_linkedin` declares `format: gif`,
`animation_linkedin_video` declares `mp4`; a `deck` declares `format: html`, which is
authored directly (no transcode) and whose paired `out.mp4` the composer renders in the
same turn. The vendored GSAP is served as a sibling of the composition (`gsap.min.js`),
staged into the run directory by the session server: an absolute `/opt` path 404s at
render time. Rationale and the rollout are in
`openspec/changes/add-agent-authored-assets/` and
`openspec/changes/upgrade-visual-studio-authoring/`.

**Failure and retention.** `settings.errorWorkflow` points at `Visual Studio Error`, which
posts the reason to the `workflows` Slack channel and removes the run's temp files; the
studio's own graph has no Slack, no schedule, no GitHub node and one terminal node. A
failed composer costs one asset, not the run: `execute_author` carries
`continueErrorOutput` and `neverError`, so a 4xx body or a transport failure reaches
`agent_result` as the asset's `ERROR` — `authoring failed: <the session's own reason>` — while
`store_artifact` and `store_paired_artifact` keep continuing on error for the failure they
alone can see (for a deck, the deck is kept and the missing paired video is reported). Before
2026-10-24 the authoring call forwarded its input and set no `json.error`, so the asset named
the store's 404 on an artifact that was never rendered and the session's reason (`EEXIST`,
a stalled model call) was lost. **`continueErrorOutput` splits one result across two outputs, so
the failure path has to read output 1**: on 2026-11-14 (execution 16743) a 40-minute authoring
timeout left output 0 empty, `agent_result` and `prepare_stills` both read `first(0)` unguarded,
and the run died with `Cannot read properties of undefined (reading 'json')` — the asset
reported the store node's absence instead of the timeout and the caller's fallback never ran.
Now `agent_result` reads both outputs and `prepare_stills` tolerates the empty one. The
authoring call waits **1 800 000 ms** per try (2 tries, 20 s apart): a 30 s / 900-frame 4:5
composition costs ≈ 5 min per full render on the software GPU, and the composer in that run
spent 25 of its 40 minutes on five of them, so the timeout is a budget the composer can still
exceed — its own iterations are the cost, not the model's answer. `Visual Studio Prune` runs
daily at 04:00 UTC and deletes rows of
`TemporalFiles` whose `updatedAt` is older than an hour — the same rule `File Webhook`
applies on request, and the reason a quiet week cannot leave its rows behind — and the
bucket objects under `visual-studio/` older than **two days** — the delete is proven by
probe, while a 04:00 run *meeting* a stale object is still unobserved, because S3 sets
`LastModified` itself and a stale one cannot be staged.

**The asset lives in Garage and nothing writes a run row.** An **agent** asset is stored by
the `utils` MCP server, not by the workflow: `store_artifact` (and `store_paired_artifact`
for a deck) call `temp_store` with the session's own `/artifacts/...` URL and the key
`visual-studio/<RUN_ID>-<ASSET_TYPE>.<ext>`, and answer with the key and the byte count.
The bytes go from the session's HTTP route to Garage without passing through n8n at all,
which is the only shape that works here — a session pod **cannot be given a credential**
(`AgentRuntime.spec` has no `env`, `HarnessSession.spec` has four fields, and the Agent's
`env`/`volumes`/`volumeMounts` are AgentRun-only, verified by rebuilding the pod), and a
workflow that fetches and uploads stores the asset as surely as one that carries it
(measured: +6 `binary_data` rows and ~1 MB for one still run). `agent_result` parses the
answer into `S3_KEY`/`S3_BYTES` and `set_result` carries them, plus the resolved
`SESSION_ID`. There is no `visual_studio_table`: it reached **202.5 MB against its 200 MB
cap with only 12 rows**, four of them 32-34 MB, because the row carried each asset as a
base64 data URL, so every run failed at `record_run` *after* authoring and rendering
correctly — and when the row was emptied the table was deleted, because nothing had ever
read a row. `LinkedIn Post Sharing` reads the key and fetches the bytes through a signed
URL, which is what `temp_retrieve` is for.

**The studio now holds no S3 node at all**, and the raster path is why that is a decision
rather than an omission. `prepare_uploads`/`upload_assets` were left in place at first,
on the reasoning that they skip any asset without a data URL — which, once an agent asset
stopped carrying one, is every agent asset, leaving them to handle the raster asset alone.
That reasoning is wrong and the run said so in one line: with an agent-only run
`prepare_uploads` emitted **zero items**, `upload_assets` and `set_result` never ran, and
the webhook answered `No item to return was found` (execution 13401). A node that filters
its input can empty a chain, so the chain is gone: `merge_branches` feeds `set_result`
directly. A raster asset keeps the data URL the image model returned — those bytes are made
*inside* n8n, so no store can fetch them, and nothing read its key: the LinkedIn image path
takes its bytes from the image creator's `omImage`. A still run therefore costs its own
data URL in `execution_data` where an agent run costs none — **2,330 kB measured** on
2026-10-15 (execution 13417, a 1080x1350 PNG), against the 12-13 kB an agent run records. Two traps survive in
`Visual Studio Prune`, which still uses the S3 node: `list_assets` lists the prefix
**`visual-studio/` with its trailing slash**, because `file:getAll` sets a `/` delimiter and
with `visual-studio` the key's own slash makes it a CommonPrefix, so the object is never
listed (measured against the live node: 0 items, then 2) — the same delimiter is why the
store refuses a nested key. The error workflow writes no row either;
the node that used to write one (`record_failed`) carried `onError:
continueRegularOutput` and hid its own failure the same day — the write hit the size limit,
the workflow reported `success`, and no `FAILED` row existed for the run. Both nodes are
gone with the table.

**`Visual Studio` records its runs again, and the others must not.** `saveDataSuccessExecution`
is `all` on the studio — the point of moving the bytes out — and `none` on
`Visual Studio Test`, `LinkedIn Post Sharing` and `Visual Studio Prune`, whose payload still
*is* an asset (the test workflow's binary, the downloaded video it hands to LinkedIn, the
rows `deleteRows` returns). Without `none` n8n persists a copy of every rendered asset per
successful run: measured, `Visual Studio Test` alone was 511 MB across 46 runs and
`Visual Studio` 377 MB across 92, against a 1 GB `execution_data`. `saveDataErrorExecution`
is left at its default, so a failure still records everything needed to diagnose it. Note
that n8n persists *binary* data too, in Postgres, not only the JSON payload: measured on
2026-10-14, `binary_data` is **249 MB across 903 rows** and `execution_data` **1060 MB across
1405 rows**, in a 1335 MB database — so a run that carries an asset as binary costs the
asset's size as surely as one that carries it as a data URL. Recording is safe on the studio
only while its graph carries no bytes, which is what
`agents/n8n/scripts/test_storage_retention.py` asserts: it splits the workflows that may
record from those that must not, and fails if a data URL or a `fetch_artifact` returns to
the studio. **Measured 2026-10-15, execution 13406**: a run that produced a 9,326,134-byte
asset recorded a **13 kB** payload holding the key — where run 13356 recorded 80,838,754
characters for the same asset as a data URL — and `binary_data` gained no row for it. The
four binary rows a studio run does add are its `DownloadTemplate` children fetching the
config files, ~10 kB in total, which is a pre-existing cost of that fetch.
`openspec/changes/archive/2026-10-15-upload-assets-from-the-producer/` is the record, including the three
measurements that closed the other shapes.

**Verification is manual — there is no CI coverage for n8n.** The claims above were checked
by POSTing to the live webhook and by `--require-edge` graph checks. Read the live workflow
back after every apply and diff it against the export before believing a change landed.

**The studio can be exercised without touching a pipeline.** `Visual Studio Test` holds its
parameters in a Code node and ends in one item per asset — the summary plus the asset
itself as binary — so it runs from the editor's *Execute workflow*, or by POSTing
`/webhook/visual-studio-test` with any of `CONTENT`, `ASSET_TYPES`, `FEEDBACK`, `FORCE` or
`STYLE`. Its `params` and `call_studio` nodes carry no `SCENES` and no `EXTRA_PROMPT`, so a
scene count cannot be passed through it: send that request to the studio's own
`POST /webhook/visual-studio`, which takes the full contract. Its default is the cheap path
(one `image`, no
composer turn); set `ASSET_TYPES=animation`, `animation_linkedin` or `deck` to exercise the
composer, and `FORCE` to pin the form. It computes `TOTAL_PIXELS` and
`LINKEDIN_GIF_CAP_OK` for a GIF, which is how the platform's pixel cap can be checked by
eye rather than by memory.

**A webhook whose path declares a parameter is served under its `webhookId`, and that URL
is not the obvious one.** `File Webhook`'s path is `76a3521f-…/:fileId`, and the address
that works is `/webhook/76a3521f-…/76a3521f-…/<fileId>` — the id, then the declared path
with the parameter substituted. `/webhook/76a3521f-…/<fileId>` answers 404 "not
registered", which is presumably why `Image Content Generator` already publishes the
doubled-id form; the shape was verified by fetching a real asset on 2026-10-01. `Visual
Studio Test` uses it to hand back the assets it produced: each is written to
`TemporalFiles` and returned as a `DOWNLOAD_URL`, and the links stop working about an hour
later because `File Webhook` deletes rows whose `updatedAt` is older than that on every
request.

## Post hooks and the visual intent

A post's **hook** is decided once, by the **writer's own drafting turn**, and carried on
the row. The single list is `agents/n8n/datasets/hook_types.json` (19 hooks grouped by
intent — argument, evidence, news, reference, narrative), and it is the only copy: the
post creator fetches it (`download_hook_registry`), a row whose `HOOK` is blank is handed
the rendered eligibility list on the writer's brief and the writer answers
`<hook>ID</hook>` beside the post, and the chosen hook's `opening` and registry visual
defaults are written to the row at draft-parse. Each hook declares `when` (eligibility),
`opening` (the shape the post's first lines take — format, length and closing stay the
writer's own variety), `visual` (`form` one of `FORCE`, `scenes`) and `image`.
**Animation is unconditional for external rows**: no hook declares a motion flag and nothing sets
one, so every admitted external row is `POST_MEDIA=ANIMATED`; the still-image path is only the
fallback when the visual author fails, and the manual `POST_MEDIA=STATIC` override. A row from the
personal blog is the exception: the curator writes `POST_MEDIA=BLOG_IMAGE`, and the publish uses
the blog post's `og:image` instead of authoring a second visual.

The judge is a **selection gate only**: `postability`, `blocked` and `evidence` are its
whole verdict — the evidence is shown in the Slack digest and is not stored in the queue,
since the `RATIONALE` column was deleted — and it runs on `glm-5.3-flash`. It no longer
classifies — the judge-written `angle` was removed outright (a
≤30-word direction from one model was steering a smarter one that could not overrule
it), and the hook/visual choice moved to the drafting turn, which is when classification
matters and which the stronger model performs anyway. `admit_to_backlog` writes `HOOK`,
`VISUAL_FORM` and `SCENES` blank; `LinkedIn Post Sharing` writes `HOOK` only
(`update_hook_columns`) once the draft's `<hook>` answer is parsed and validated against
the registry in code. The writer's own form and scene count are **hints**, carried to the
studio as `SUGGESTED_FORM`/`SUGGESTED_SCENES` and never written back to the row: writing
them would turn this run's answer into the next run's pin. A missing `<form>` tag, or an id
the brief's list does not carry, is no hint rather than a failed post; the studio's form
stage decides. A non-empty `VISUAL_FORM` or
`SCENES` cell is therefore a person's edit, read at run start
(`select_article_to_post.VISUAL_FORM`) as `FORM_PIN`, and a pin wins: it becomes `FORCE` and
skips the form stage. The studio's form stage owns the decision otherwise — the critic
recommends, the person picks on the six-hour card — and a later run never reads a previous
writer's answer as a human pin. Rows written before this change can
still hold a writer's form in `VISUAL_FORM`; a non-empty cell is read as a pin, so those
cells are cleared once and a pin is only a person's edit after that. A row whose `HOOK` is already set — a human edit,
a pre-change row — keeps the assigned shape, and a retry continues the session whose
stored directives carry the chosen hook, so a re-draft does not re-choose. The backfill
re-judge pass is retired: a hook-less queued row is the normal pre-draft state, not a
defect. The registry is read from GitHub `main`, so that half is live on push; the post
prompts live in the writer adapter's image and ship with it, and the workflow edits are
live only after `scripts/apply_workflow_changes.py`.

**The hook's visual is a default, not a decision.** A row that pins `VISUAL_FORM` or `SCENES`
keeps it: `LinkedIn Post Sharing` passes both to the post creator, and a non-empty cell wins
over the hook's `visual`. That is what the registry comment always claimed, and what
`parse_llm_output` did not do until 2026-11-22 — it overwrote both with the registry default
every time, so an architecture article could not be told to be a story without changing its
hook. The writer's answer is now a hint too: the hook's `visual` reaches the studio as
`SUGGESTED_FORM`/`SUGGESTED_SCENES`, and the studio's form stage chooses among the shapes
that fit the content. The hook itself is chosen by argument before topic: when several
`when` clauses fit, the writer takes `argument`, then `narrative`, `evidence`, `news`,
`reference`, and a reference hook (`ARCHITECTURE`, `LANDSCAPE`, `ROUNDUP`, `COMPARISON`,
`CHECKLIST`) is for a post whose point **is** the structure or the survey. Measured:
`ARCHITECTURE` → `diagram` was chosen for an article whose payload was observability, and
execution 17543's 30 s clip became a tour of the stack; `VISUAL_FORM=story` plus `SCENES=3`
on the row is the override that does not rewrite the post. The shape above is the committed
design — the live instance still runs the judge-classified variant until the applies
land. `[UNVERIFIED] live`

Because the lane sends no count unless the chosen hook's default carries one, an intro
cannot key on one: the three animation types declare `introScene`, and
`build_author_brief` asks for an opening title naming the subject whether `SCENES` is
declared or blank (run 14335 opened cold on 2026-10-19, and only a human retry asked for
the title).

## LinkedIn post media

`LinkedIn Post Sharing` carries one media item per post, and which one is the **row's**
decision: `content_queue.POST_MEDIA` of `ANIMATED`/`AGENT` requests the animation and
anything else (`STATIC` or blank) takes the still path. A non-empty `VISUAL_FORM` on the
row is a **human pin** that becomes `FORCE` and skips the form stage, and `SCENES` pins a
list's item count; neither is written by this lane. `POST_MEDIA` is written by the
curator from the judge's intent and stays human-editable, so a person can force either way
by editing it — one media column, not two. An animated row asks `Visual Studio` for
`animation_linkedin_video` (mp4, the feed's 4:5 aspect, 30 s) and attaches the approved
asset; a blank or `STATIC` row takes the `LinkedIn Image Creator` path exactly as before.
`poster_gif` remains a supported type for a caller that requests it explicitly; the
animated branch no longer maps a `poster` form to it. That still is budgeted for a glance
rather than a read — one headline, one wordmark and three
labels of one or two words (`agents/n8n/prompts/linkedin_image_prompt.md`) — and it has no
critic pass, so its prompt is the only gate on how much text reaches the image.

Both media kinds pass through the same **decision point**, `if_video_publish`, which sits
on the text approval's output and reads the asset's own `CONTENT_TYPE`, never the
requested type name: `video/mp4` takes the video path, anything else
(`image/gif`, `image/png`) keeps the existing node path (`send_2_linkedin_omImage`, which
still picks whichever conversion ran with `$('convert_animation').isExecuted ? … :
$('convert_image')…`). **The installed `n8n-nodes-base.linkedIn` node cannot upload video**
— its `shareMediaCategory` is `IMAGE`/`ARTICLE` only (verified in the live pod,
2026-10-11) — so the video path is the LinkedIn API directly: `linkedin_register_video`
(`POST /v2/assets?action=registerUpload`), `linkedin_video_upload` (the signed
`uploadUrl`, used as-is with no credential), `linkedin_post_video`
(`POST /v2/ugcPosts` as `shareMediaCategory: VIDEO`), reusing the same `linkedInOAuth2Api`
credential; the post id is read from the `x-restli-id` response header and the published
link resolves from whichever path ran. The video path is **verified against LinkedIn**: a
live publish on 2026-10-15 (execution 13429, task 8.7 of `upgrade-visual-studio-authoring`)
answered `201` from `linkedin_post_video` with `urn:li:ugcPost:7516401811025719298` read
back out of `x-restli-id`. The `animation_linkedin`
GIF type stays available for a caller that wants the animated image.

Five things about the branch are deliberate:

- **It branches on the asset, not the run.** The studio reports its run `STATUS: PARTIAL`
  whenever a requested type is unavailable, so `check_animation_result` tests the asset's
  own `STATUS`/`ERROR`.
- **A failed animation never blocks the post.** The failure output lands on a Slack form
  naming the article and the reason, which offers a re-author or the still, and an answer that
  never comes takes the still on a 30-minute bound (`options.limitWaitTime.values`) — either
  way it continues into the image branch *before* the image's own approval gate, so the
  substitute is reviewed as an image instead of silently replacing the animation. The branch
  tests for the retry **action**, not for the still, because an expired `sendAndWait` resumes
  with the node's own input and no `data.Action`: the inverse wiring would re-author an
  unanswered failure forever.
- **A rejection continues the thread.** A post has one media asset, so nothing needs
  keeping in step; the retry form's feedback is passed straight back to the studio as
  `FEEDBACK`, and the animated branch names a session derived from the article — an
  FNV-1a hash of its URL (`lips-<hash>`), the same identity the post session uses, because
  a row number moves when expiring rows renumber the queue and a reused row would make the
  retry *edit the previous article's* composition. So the retry edits the composition the
  rejection named instead of authoring a new one. This reverses the earlier "free to
  re-author" stance, which was chosen when the composer could not see its own previous
  work; the cost of losing an approved composition now outweighs the freedom, and a caller
  that genuinely wants a fresh take sends no `SESSION_ID`. See *A session is a thread* above.
- **The video is briefed with the post alone, because it is the post's summary.** The
  still path hands the image model the article's evidence line as its own `EVIDENCE` field,
  where the prompt makes it one anchored fact; the animated branch used to prepend the same
  line to `CONTENT`, and a brief that opens with an article-level fact is how a post's video
  became an explainer of the article (2026-11-20: `lips-60` titled
  "The ticker you can trust" against a post whose claim was conditional, and a scene
  asserting the lakehouse is "not the source"). The composer now receives the post text and
  `prompts/visual_scene.md`'s rule that the content is the only source, and the critic
  judges fidelity against it. The brief ends with the source as data —
  `Source: <host>`, derived from the row's URL by the video call, never typed into a
  feedback note — and the closing scene prints it verbatim; before that the composer took
  the word "website" from a reviewer's sentence literally and shipped `Source: website`
  (execution 17458, 2026-11-21).
- **The reviewer sees the motion**: the asset is uploaded to Slack before the double
  approval, and the approval names the studio run, the frame count and the content type.

**A visual rejection names a category as well as prose.** The video and still retry forms —
and the article lane's asset form — carry the same `Directive` dropdown the post form uses:
too much text, shapes overlap, arrow wrong or missing, hard to read, wrong focus, adds a
claim not in the text, off-brand, other. The label is prepended to `FEEDBACK` as `[label]`,
so the composer reads the category before the sentence, and the options are the critic's own
items (`prompts/visual_review_composition.md`), so a person and the critic name a defect the
same way. The render-failure form keeps free text only: the asset's failure reason is the
correction there, not a rejected composition.

The GIF type's budget (8 fps, 48 frames, 776 px = 36,130,560 pixels) is what keeps the GIF
inside LinkedIn's documented cap of 500 frames or 36,152,320 pixels; frames and viewport
are a trade — more frames read smoother but must shrink to stay under the cap. No animated
type declares a hold: the brief asks for an ambient idle, not a frozen final frame. The
branch's wiring is asserted offline in
`agents/n8n/scripts/test_linkedin_animated_media.py`, which also fails if a node that needs
a credential has none or if the export has no published version.

## Article Creator

Two workflows. `Article Content Writer` is the entry point (a manual trigger and a cron at
08:00 UTC Tuesday and Thursday) and owns the sheet, the slug, the assets and the publish;
`Article Creator` is the sub-workflow that runs every writer turn, called with `TASK` (`outline`,
`draft`, `aspects` or `improve`), `TOPIC`, `DESCRIPTION`, `URL`, `CONTENT`, `MAX_WORDS`, `ASSET_TYPES`,
`EXTRA_PROMPT`, `FEEDBACK`, `AUDIENCE` and `ROW_NUMBER`, plus `DRAFT_TITLE` and `DRAFT_TEXT` for
the aspect and edit turns, `FINDINGS` for the edit and `PROBLEM` on its retry. The creator's
`executeWorkflowTrigger` is why the public API cannot start it — a verification run goes
through a temporary `webhook → executeWorkflow` probe, as every live check here has.

**The board issue follows the entry, and publishing closes it.** A row the curator imported
carries `ENTRY_ID=gh-<n>` and the issue's own `LINK`, and the lane mirrors its pipeline state onto
that issue's Project `Status` through one helper sub-workflow, `GitHub Board Status`:
`IN_PROGRESS` → In Progress, `WAITING_APPROVAL` → Code Review, `PUBLISHED` → Done, `ERROR` and a
blocked publish → Blocked, `CANCELLED` → Backlog. The helper resolves the project, the `Status`
field and the option ids from the issue's own project item, so no project id is copied into a
workflow; it takes the pipeline state from the entry and skips a row whose `ENTRY_ID` is not
`gh-<n>`, because a hand-added row has no card. On publication it also comments the published URL
and closes the issue. A board write that fails is posted to Slack and does not stop the article:
the sheet is the lane's record and the card is a side record. `notify_assets_blocked` ends at
`board_status_blocked`, so a blocked publish reads Blocked on the board while the sheet stays
`IN_PROGRESS`.

**An outline gates the draft.** Before any draft, an **outline turn** runs: `TASK=outline` proposes two or three candidate indexes
(shape, one-line outcome, ordered sections with a one-line job each) from the entry's
fields and the row's source seed — same session, `--no-tools`, no lookups — and a
blocking Slack form picks one (or cancels). The chosen index, plus any edits the form's
textarea carries, is written to `article_queue.OUTLINE` and passed to the drafting and
improvement turns as the plan the article writes to; where the row's `DESCRIPTION`
itself sketches a structure, the approved outline outranks it. An outline turn that fails
or parses empty retries once, then the row goes `ERROR` through `build_failure` — a
blind draft is never the fallback. The drafting **gate does not count sections against
the outline** (the counted-sections registry of 2026-10-30 was reverted the same day):
its enforcement is the writer that reads it and the human who approved it. A stale
claim resumes with its `OUTLINE` cell set and drafts directly. `[UNVERIFIED] live`

**The entry point reaches the writer only through the sub-workflow.** `switch_task` reads
`TASK`, which `set_workflow_vars` normalises and defaults to `draft`: `aspects` goes to
`build_aspects_request` → `request_aspects`, `improve` to `build_improve_request` →
`request_improve`, `draft` to `build_article_request`, and any other value to `bad_task`, which
fails rather than spending a draft. The aspect and edit requests carry the draft of record and,
for the edit, the merged findings and the objective problem the entry point's code re-check
named. Each request's normal and error outputs meet one `noOp` whose item is the sub-workflow's
answer, so `merge_aspect_findings` and `check_improved_draft` read the same `statusCode`/`body`
shape whether the turn was called directly or through the sub-workflow. `Article Content Writer`
holds no writer URL, no request body and no writer HTTP node. A creator-side pre-flight failure —
an unset `ARTICLE_WRITER_URL`, a missing `ROW_NUMBER` or an empty `DRAFT_TEXT` — arrives the same
way an adapter turn's failure does: the aspect pass reports `aspects: unavailable` and the edit is
`FAILED`, while the draft turn still ends the run through `build_failure`. The pre-flight moved
into the sub-workflow with the requests, so the entry point no longer fails the whole run on it
before the advice turns, which degrade by design.

**A draft is reviewed before it is returned, and an over-budget one is retried rather than
fatal.** The writer owns the review turn: `parse_article` → `build_review_request` →
`request_review` → `parse_review_verdict` → `merge_article_verdict` → `switch_article_check`,
whose three outputs are `set_output` (accepted), `set_error_max_tries` (bound reached) and a
fallback back to `build_article_request`. The request carries the parsed draft and the entry's
fields; the adapter renders `article_review.md` and answers `<output>true|false</output>` plus an
`<explanation>`, which `parse_review_verdict` turns into the same `output`/`explanation` pair the
graph used to parse itself. The retry sends the explanation back to the same session as
feedback, so a rejection cannot resubmit the same prompt. The bound is
`{{ $runIndex + 1 }} > MAX_TRIES` with `MAX_TRIES = 3`, copied from the LinkedIn lane rather
than re-derived — which means it admits **four** drafts, measured live (executions 13892,
13913, 13994): the name bounds the retries, not the drafts. Ten model nodes remain in this
repository, all outside the article lane; the article lane's model calls now live behind the
adapter's HTTP endpoint.

**The budget is checked in code and beats the reviewer.** `parse_article` counts the body's
words itself (markers excluded) and reports `PROBLEM` as *data*, never a throw; a count asked
of a model is a count that gets invented. `merge_article_verdict` rejects on that `PROBLEM`
whatever the reviewer's `<output>` said, and prefixes the reason with the parser's own numbers
— so the answer carries `OVER_BUDGET: 462 words against a limit of 440 (MAX_WORDS=400) Body is
462 words, so cut 22 words.` A `MAX_WORDS` that is missing or non-positive still
throws: that is a caller bug, not a draft to retry.

**The writer counts its own words before it answers, because it cannot count prose.** The drafting
turn was told "at most 1200" and nothing else, so it wrote 1,377 and every retry it spent landed
past the 1,320 limit; row 4 (execution 16323, 2026-11-10) ended `MAX_RETRIES_EXCEEDED:
OVER_BUDGET: 1377 words against a limit of 1320`. The server now passes the turn's budget as
`PI_WRITER_MAX_WORDS` to the draft and improve turns, and `check-article` prints
`WORDS: <n> of <limit> (budget <max>) — cut at least <k> words` using the same `articleWordCount`
and `articleWordLimit` as the gate, exiting non-zero when the body is past the limit. `writing.md`,
`article_task.md` and `article_improver.md` tell the model to run it and cut until the count is
inside; `wc -w article.md` counts the title and marker words too, so the prompt names it as a rough
guide and `check-article` as the number the gate uses. The image carries `wc`, `grep`, `jq` and now
`rg` (the audit prompt already claimed it).


**The gate allows a 10% counting margin, and the reviewer is told that limit rather than the
budget.** `limit = Math.ceil(max * 11 / 10)` — integer arithmetic on purpose, because `1200 * 1.1`
is `1320.0000000000002` in a double and `Math.ceil` would then add a word, in a place nobody looks.
A drafting model cannot count words: on 2026-10-30 row 3 spent all four drafts and the run at
**1248 against 1200**, 48 words over, with every other check passing and the reviewer's own note
saying so. Ten percent absorbs the slip and nothing more; the writer and the improver still aim at
`MAX_WORDS`. The margin exists in one place only if the reviewer also reads it — `merge_article_verdict`
requires the reviewer's `true`, so `article_review.md`'s length check takes `{{ WORD_LIMIT }}`, which
the adapter derives from the brief's `max_words` with the same formula, and `{{ WORD_COUNT }}`, which
it recounts from the draft it was sent. `check_improved_draft` carries that formula in n8n, because
the re-check is a code gate rather than a model judgement, and `article.test.mjs` pins the adapter's
half across the boundary.

**The gate reads the writer's own rules file.** The adapter renders `RULES` from
`agents/adapters/pi-writer/prompts/article_writer_system.md`, the same file a draft is written
under, so the gate cannot be checking a second copy that drifted. The review is a
`request_review` HTTP call, not a `DownloadTemplate` fetch: the file never leaves the image.

**A review turn that fails is a rejection with the reason, not a dead run.** The call used to be
`check_article_llm` with `retryOnFail: true, maxTries: 5`; one 30 s LiteLLM timeout had ended a
run that already produced four drafts (execution 13975, 2026-10-18). It is now an HTTP node with
`neverError: true` and `onError: continueErrorOutput`, and both outputs join `parse_review_verdict`,
which reports either failure as `output: false`: an error status becomes `REVIEW: HTTP <status>:
<message>`, and a transport failure becomes `REVIEW: <message>` from the error item.
`continueErrorOutput` rather than `continueRegularOutput`, because the regular mode forwards the
node's input unchanged and sets no `json.error` (the 2026-09-28 note above), so a dead connection
would read as "no verdict" and lose its cause. The loop retries with a real cause and a failed
reviewer never loses the draft. The same settings are on `request_aspects` and `request_improve`
in `Article Creator`, whose answers the entry point's parsers read the same way.

**The gate reads the pages the writer fetched, not only the seed page.** The `<source>` block in
the review prompt is the row's `CONTENT`, the page the entry links to; the writer may fetch up to
three more pages during the draft. Those pages are above the review turn in the same session, so a
fact from a fetched page is sourced and only a fact absent from all of them is invented. Execution
16033 (row 3, 2026-11-07) made this explicit: the draft used the Ensembles page's platform-team
roster, its schedules and its `authRefs` patch, and every review turn rejected them as "not in the
Source Material" because the seed was the docs home page. The writer kept the grounded facts, the
loop exhausted its bound and the entry ended `MAX_RETRIES_EXCEEDED`. The fact check now accepts a
fetched page's facts and says where those pages are.

**The gate must name the marker's form, not its id.** The reviewer's check read "spelled as the
type id", the reviewer took that to mean the bare id, and the first live runs rejected a
*correct* `<!-- asset:image_wide -->` twice — after which the writer dropped the marker
altogether, so the gate destroyed the thing it was checking (executions 13892 and 13913). The
publishing step is the authority: `build_commit_files` matches
`new RegExp('<!--\\s*asset:' + type + '\\s*-->')`. `prompts/article_review.md` now states that
form, and `test_both_prompt_files_name_the_same_marker_form` holds it to the writer's rule. This
is the 2026-09-30 LinkedIn failure in a new place: a rule the gate enforces has to be one the
drafter can satisfy.

**A caller's `EXTRA_PROMPT` reaches both passes, so an instruction that fights the budget makes
the loop unsatisfiable.** It is injected into the drafting prompt and into the reviewer's own
`## Extra rules`, so "write at least 500 words" against `MAX_WORDS=400` overshoots on the first
draft, is cut back on the retry (the feedback outranks it) and is then rejected by the reviewer
for breaking the very rule that forced the overshoot — the loop cannot converge and burns its
bound (execution 13975). Recorded as an open question in the change, not fixed: the LinkedIn lane
passes `EXTRA_PROMPT` to both passes the same way. Keep an extra prompt compatible with the
budget.

**The commit carries the entry's requested set and nothing else.** `read_asset_rows_for_publish`
filters the asset table on `ENTRY_ID` alone — no type, no status — so a row for a type the entry no
longer requests used to be committed as well: an orphan image under `docs/img/` that no marker
references, and a commit that did not match the asset set the run reported. Found 2026-10-17 while
applying 4.17 and worked around by deleting the stale row by hand, which is a workaround nobody
would remember on the next entry whose requested set changed. `select_article_to_queue` now emits
`REQUESTED_ASSETS` — the set it already derives with the hero rule — and both consumers read that
field: the publish gate stops deriving the rule a second time, and `build_commit_files` filters the
rows it commits to it and logs the types it left out. `PHASE === 'publish'` already implies every
requested type is `APPROVED` (the selector computes `pending` from the same set), which is why the
filter is on the type and not on the status: a status condition could only drop an asset the gate
had cleared. `test_the_requested_set_is_derived_once_and_read_by_its_consumers` pins that the hero
rule exists in exactly one node.

**Every multi-condition Data Table filter must set `matchType: allConditions`.** n8n 2.47's Data
Table node defaults `matchType` to `anyCondition`, and the four nodes that carry two conditions —
`store_assets`, `mark_asset_approved`, `mark_asset_cancelled`, `record_asset_paths` — had no
`matchType` in their parameters. So `ENTRY_ID = gh-80` **or** `ASSET_TYPE = svg_wide` matched every
row for the entry: the `store_assets` upsert for `svg_wide` updated the `image_wide` row too and
wrote `ASSET_TYPE: svg_wide` into it, leaving no `image_wide` row at all. The publish gate then
reported `image_wide=MISSING` and stopped the run with a notice telling the reader to re-run "once
every requested asset is approved" — which no longer described the state (row 3, 2026-11-10). All
four now carry `matchType: allConditions` in the export and live; a single-condition filter needs no
`matchType` because there is nothing to combine.

**A retry is handed the draft it rejected, in both lanes.** The reviewer's reason says "apply these
changes", and the drafting prompt carried the reason and no draft — so the drafter rewrote from
nothing, and on 2026-10-18 it went looking for material instead of editing: the retry turn called
`research_sources` with the same query seven times and `read_page` on the same page six times, 13
tool calls and 16 model calls, until the agent answered `Max iterations (12) reached` (executions
14018, 14020) and the run was lost with no draft. `build_article_request` now passes the rejected
draft as `previous_draft` and `download_post_prompt` as `PREVIOUS_POST`; both prompts say to edit it,
and the article one says to re-read only a source the feedback names. Measured on the next run (14071): 617/400 words →
retried → 387/400 accepted, the retry carrying 3,717 characters of the rejected draft and keeping
its opening sentence, with **one** lookup in the whole run. Three things about the expression:
`.last()` and never `.item`, because the paired-item lineage runs back through the switch and
silently resolves to `undefined` (the 2026-09-30 `VARIETY_DIRECTIVES` failure); not `.first()`, or a
third attempt edits the first attempt's draft and never converges; and `isExecuted`, because the
first attempt renders the same node with `parse_article` not yet run. In the post lane the graph
must be applied **before** the prompts are pushed: a pushed prompt naming a placeholder the graph
does not pass stops every run, while a graph passing a var the prompt does not use is harmless. The
article lane is the reverse — its prompts live in the writer image, so the image goes first (see
Push order above).

**A human retry had the same gap in a new place, and it was the one the owner hit.** `PREVIOUS_DRAFT`
lives *inside* the sub-workflow, so it spans one invocation — and a person answering the approval
re-enters `execute_article_creator` as a **new** invocation, where `parse_article` has not run. Run
14178 (2026-10-18, still `waiting`) measured it: 14180's internal retry carried its rejected draft
(24,675-char prompt), while 14187 and 14191 — two human rounds — each rendered an empty
`## Previous Draft` and wrote a fresh article, the second against feedback naming a single section.
Both lanes now hand the retry the draft the human read, taken from the call node's **own** earlier run
(`$('execute_article_creator').last().json.text`, `$('execute_post_creator')` likewise), and the
sub-workflow prefers it only when it holds none of its own, so the internal loop is unchanged. No
store was read instead: the post lane has none (`content_queue` carries no post column) and the
article's `article_drafts` row is a copy of what the run still holds. That a node may read its own
earlier runs is measured rather than assumed — a probe cycle on 2026-10-18 (execution 14195) had
`$('step').last()` answer the previous run's value on the second pass. No prompt file changed, so no
push order applies this time.

**The drafting agent's iteration cap is a cost cap, not a spiral fix.** `maxIterations` went from 8
to 12 in October for a measured reason — every model failure inside the agent loop spends an
iteration, and a run with three failures exhausted 8 before writing (execution 13603). It does not
stop a spiral: 13603 spiralled to 16 tool calls at 8, and 14020 to 13 at 12, both ending on the cap.
Lowering it trades one failure for another, so it stays at 12 and the fix is the draft the retry is
handed.

**The requested asset set names each type once.** `select_article_to_queue`'s `requested()`
de-duplicates `ASSET_TYPES` before applying the hero rule: a row naming a type twice — the live test
row held `svg_wide,svg_wide` — was requested twice, which is two studio calls for one type and two
committed files at one `docs/img/` path. One de-duplication in the selector covers every consumer,
because the gate and the commit path read the field it derives.

**The gate judges the checks it is given, and nothing else.** `prompts/article_review.md` states its
scope: the checks listed, plus the human feedback. The entry's `TOPIC` and `DESCRIPTION` are context —
what the piece is for — not checks. Until 2026-10-18 they were enforced as checks, and the failure was
total: execution 14055's row said *"Plain language and no deep Kubernetes detail"*, the subject is a
Kubernetes-native CRD project, and the human's retry feedback asked for the opposite. The gate rejected
**four** drafts for the same reason — naming a custom resource, a controller, an admission webhook,
Helm — which is the vocabulary the subject is made of and which the writer's own rules invite by
calling the reader a practitioner. The run spent 20 minutes, burned its bound and failed with no draft.
An invented check is unfixable by construction: the drafter cannot read the reviewer's inference, so
the retry just carries it. The same prompt now also says the draft it is given is the **body only** —
`parse_article` strips the H1 into `TITLE` and passes the two separately — so an H1 is not required in
it; two of those four rejections demanded one, which no body can ever have. Both lines are pinned by
`test_the_reviewer_judges_only_the_checks_it_is_given` and
`test_the_reviewer_is_not_asked_for_an_h1_the_body_cannot_carry`.

**A run that fails before publishing records it and tells a human.** `fail_draft` was a bare
`stopAndError` and no node in the entry point wrote `STATUS=ERROR`, so a failed run left whatever the
last phase wrote: execution 14055 posted a draft for review at 09:14, failed at 10:14, and the row
still read `WAITING_APPROVAL` with an empty `ERROR` — claiming a live approval nobody would review.
Nothing else reported it either, because the run was **manual** and n8n does not invoke
`settings.errorWorkflow` for one. The failure path now runs `build_failure` → `record_failed_draft`
(`STATUS=ERROR`, `ERROR=<reason>`, `UPDATE_DATE`) → `notify_draft_failed` (the `workflows` channel) →
`fail_draft`. Two details are load-bearing: `fail_draft` reads the reason from `build_failure` rather
than `$('execute_article_creator').item`, because a paired-item read through new nodes is the
2026-09-30 failure in a new place; and `ERROR` had to be set `removed: false` in the Sheets node's
schema, or the column is silently not written. A row in `ERROR` is **not** picked up again —
`pick_candidate` selects `QUEUE` rows and stale claims — so it waits for a person, which is the
deliberate direction.

**The draft is a session turn, not an agent node, and the prompt belongs to the adapter.**
`build_article_request` sends the entry's fields — topic, description, link, budget, asset types,
audience, extra rules, source text, feedback and the previous draft — to the `pi-writer`
`HarnessSession` as a `brief`, with `session_id: article-<hash>`, the attempt number and the
`SOURCE_HOSTS` allowlist. The adapter renders `article_writer_system.md`, `article_task.md`,
`article_structures.md` and `article_audiences.md` from its own image and never receives prompt
text, so the graph cannot drift from the words the model reads. `request_article` posts it,
`fetch_article` and
`fetch_sources` read `article.md` and the server-rewritten `sources.json`, and `parse_article`
checks the draft against that ledger. The graph holds no tool node and no drafting model node:
the only `ai_languageModel` edges left are the reviewer's. The hash is FNV-1a over the entry's
URL, or over its topic when the entry has no link, so a retry continues the session directory
instead of paying for every source again and a different entry on a reused row number starts
clean. It was `article-<ROW_NUMBER>` until 2026-11-26: row 5 held the dbt-2 article on 17 Nov
and gh-95 on 26 Nov, so the writer resumed a 5.9 MB (352k-token) session for the wrong
article, drifted into the old research and looped for 58 minutes. `request_article`'s
30-minute timeout aborted the call at 12:19, the row was marked `ERROR`, and the writer kept
running until 12:47 — after the failure had already been recorded. The post lane had the same
row-number bug on 2026-11-11 and uses a URL hash for the same reason.

The adapter is its own image (`datahub-local-ai-pi-writer-adapter`), not a profile of
`pi-render`: the writer reads pages and validates a manifest, the renderer paints a composition,
and one image for both meant each lane carried the other's toolchain. Its address is
`ARTICLE_WRITER_URL`.

**A fence is verified against the ledger the server wrote, not a memory.** `sources.json` lists
each fenced block with the URL it came from; after the turn the session server refetches every
URL, records the status and the page's hash, and drops an entry that does not answer. `parse_article`
then rejects a block that is absent from the ledger, one the page did not carry (`found: false`),
one whose dry-run failed, and one that no longer matches the server's excerpt — naming the block
and the URL in `PROBLEM`. A prose draft with no ledger entries may not fence anything: absence is
accepted, an invented command is not. The excerpt comparison is the hash comparison without a
crypto module, which a Code node cannot import.

**The ledger survives the run on the row.** `update_article_drafted` writes it to
`article_queue.SOURCES`, and the improvement pass re-checks an edit against it; a row stored before
this change has no cell, so the edit is accepted with `FIDELITY: not run` rather than silently
passing. Review is handed the same list as `{{ SOURCES }}`. **A human feedback round is the one
round that may fence a block no page carries**: a person asking for `kind create cluster` or the
provider key's Secret command outranks a ledger that project docs do not hold, so the block is
accepted, `FIDELITY` becomes `feedback`, and `UNVERIFIED` counts it for the review message. A
block the ledger does carry and that failed — `found: false`, a failed dry-run, drifted excerpt —
still fails on a feedback round; a round that changed nothing is reported `UNCHANGED` instead. The `SOURCES` column is added to the
`article_queue` page by hand before the first run: the node maps it by header, and a column the
sheet lacks is a write the run fails on.

**A failure the creator *throws* is reported the same way as one it returns.** The reporter added for
a returned failure covered only half the cases: `check_draft_error` never runs when the sub-workflow
call itself throws, so execution 14145 (`Max iterations (12) reached`) stopped the graph at
`execute_article_creator` and left the row `IN_PROGRESS` with no `ERROR` and no notice. The call node
now carries `onError: continueErrorOutput`, and its second output joins the returned-failure branch at
`build_failure`. Unlike `continueRegularOutput` — where n8n forwards the node's input and sets no
`json.error` (the 2026-09-28 note) — `continueErrorOutput` **does** set it: a probe measured
`{"message":"connect ECONNREFUSED 127.0.0.1:9","name":"Error","stack":…}` on the error output.

**That field is not always an object, so the reporter reads both shapes.** Execution 15434
(2026-10-30) failed with `Missing Prompt Variables : WORD_LIMIT` inside the creator and reached
`fail_draft` as *"no reason returned"*: `execute_article_creator` handed the reason over as
`error: "<message>\n"` — the bare string, not the object the probe measured — so a reporter reading
only `$json.error.message` reported a failure it knew the reason for as unknown, marked the row
`ERROR` with that text and posted it to Slack. `build_failure` now takes a string `error` as the
reason and falls back to `.message`/`.description` otherwise;
`test_the_reported_reason_survives_error_arriving_as_a_string` executes the committed node against
both shapes. Treat the shape as measured per call path, not as a documented contract.

**The article is written for a reader who is new to the subject, and it has a spine.** Until
2026-10-18 the rules said *"the reader is a practitioner, not a buyer"* and said nothing about the
article's shape, which is how a Sympozium introduction came back dense with custom resources,
admission webhooks and Helm for someone who had never seen the project — and how the gate then
rejected four drafts for it. `article_writer_system.md` now defines the reader as smart, busy and
**new to the subject** — an engineer from another field — and states the simplicity rules: explain
every term where it first appears (naming a custom resource is not the failure; naming it without
saying what it is for is), one idea per sentence, lead with the concrete, no sentence whose only job
is to sound impressive. It also states **the frame**, which is the same for every article: the opening
names the subject and the problem it answers, and **the close points at what to read or do next** and
never restates. The body comes from
`agents/adapters/pi-writer/prompts/article_structures.md`, rendered into the drafting brief as
`{{ STRUCTURES }}`: seven named shapes — *introduction to a thing* (why the category exists → what
else is out there and where it stops → why this one → what it does best → how it is built), *a
decision and what it cost*, *an incident and the rule it produced*, *a comparison*, *a myth
corrected*, *getting started*, *the state of a thing*. The writer picks by fit, and `EXTRA_PROMPT`
can name one, the way the post lane's extra rules can name a subject. A template registry with
counted sections, numbering and code floors was built on 2026-10-30 and reverted the same day: run
15259's draft failed every count it added, and the next draft satisfied all of them while still
carrying `<install-manifest-from-the-docs>` where a command belonged, because the entry's source
material held no commands to quote. The counts were not the binding constraint; coherence was.

**An article is one spine, one path, and the names it created.** Run 15928 (2026-11-06) delivered a
walk-through the owner cancelled: the ensemble built in step 4 was `example-team` with `analyst`, and
step 5 pasted the project quickstart's `quickstart-demo` with `assistant`, so the run could not exist
in the reader's cluster; a full Helm install sat as `### 3.1` inside the step the CLI had just
completed and introduced cert-manager after the prerequisites had closed; a "break it on purpose"
section taught the policy and sandbox model after the walk-through had finished; and the close
narrated the writing ("I did not run this"). The structure reviewers named all four; the improvement
pass fixed them and the ledger rejected its edited YAML, so the fallback sent the draft the owner
cancelled. `article_structures.md` now states the rules every shape inherits: one outcome named before
the first sentence, one path with alternatives demoted to a sentence, every later name created by an
earlier step, one job per section, numbered steps as one sequence with an unnumbered close, and a step
that ends on what the reader sees. `article_review.md` rejects those defects so the drafting gate
retries with the failure named, and `article_aspect_structure.md` reports them on the improvement
pass.

**The AI-speak list is written where each lane reads it.**
`agents/adapters/pi-writer/prompts/ai_speak.md` holds the banned words, the filler phrases and the
robotic scaffolding for the LinkedIn lane, whose rules file injects it as `{{ AI_SPEAK }}`; the gate
reads the same rendered rules, so the two turns cannot diverge. The article lane's list lives in
`article_writer_system.md` in the same directory, because the drafting prompt is the adapter's;
the article gate reads that same file as `RULES`. The clause that matters is kept with both: a
listed word is banned as filler and allowed when it names the subject, an article about a harness
says "the Standard harness". The two lanes' lists can diverge, slowly and on purpose: the
2026-09-30 failure was a gate enforcing a list the drafter was not reading, not two lanes holding
different words.

**The gate checks the objective half and not the judgement.** The new checks are the directional
close, the AI-speak from the rules, and a term the subject is built from used without saying what it
is for. "Is it simple enough" is deliberately **not** a check: that judgement is what rejected four
drafts for a Kubernetes subject and cost a run, and a rule the drafter cannot read is unfixable by
construction. The gate's scope line, added the same day, is what keeps the two apart.

**The hero a row does not name is animated: `svg_wide`, not a still raster.** The rule read *"either
raster counts as one, so a row naming the portrait `image` keeps its own choice and a row naming
neither gets the wide one, which is the frame a page wants"* — and `image_wide` is a **Gemini png**,
so a row whose own `ASSET_TYPES` was `svg_wide` (animated, `author: agent`) had a still prepended to
it. Article run 14196 measured it: `REQUESTED_ASSETS = "image_wide,svg_wide"`, the splitter's first
call was `image_wide`, and studio execution 14219 died on it — the animated asset the row actually
asked for was never authored. The prepend is now `svg_wide`, and a row naming its own raster still
keeps it: a page lead image is a legitimate still, a still nobody asked for is not. The
`split_pending_types` fallback for a row naming nothing matches. Note this is *not* the post lane's
rule — `POST_MEDIA` and its unconditional animation govern `content_queue`, and the article lane has
no motion flag at all; what it has is the requested set, and the hero is the first type in it.

**The article lane has no portrait frame, and the intake default used to be one.** `image` and `svg`
are the LinkedIn feed's 4:5 pair; the blog is read in a text column, so a 4:5 asset there is a phone
poster. `board_intake.json` defaulted every imported row to `image,svg`, and `select_article_to_queue`
counted `image` as a hero, so no wide frame was ever prepended — row gh-80, imported from the board,
was authored as a **928x1152** png (studio execution 15286), and that was the article's lead image
at 80% width in a text column. The intake default is `svg_wide` now — the composer-authored wide
SVG hero, no raster — and the selector normalizes `image` to `image_wide` and `svg` to `svg_wide`
before it derives the set: the sheet still carries rows written under the old default, and a fix
that only touched the default would leave them portrait. A row that explicitly names `image` or
`image_wide` still gets that raster; the image model is no longer an intake default, not a removed
type. Section figures are not in `ASSET_TYPES` at all: the approved draft decides how many, up to
`MAX_FIGURES` (blank = 3), and `derive_asset_plan` turns them into `figure_1…figure_N`. Both halves are one rule in one node, and the spec's older requirement — `image` is the
hero, blank resolves to `image,svg` — said the opposite and was corrected with it.

**A section figure is a positional slot, and the approved draft is the plan.** The writer may place
`<!-- asset:figure -->` after a section that needs a diagram, at most `MAX_FIGURES` times; the marker
carries no index, because an index is a number the model gets wrong and the parser can instead number
the markers in document order. `derive_asset_plan` is the one derivation: it reads the stored draft
and the run's asset rows, emits the hero types plus `figure_1…figure_N`, each figure with its section
heading and the section's text, and everything downstream — `split_pending_types`, the publish gate,
`build_commit_files` — reads that plan. The studio is asked for the registry type `figure` once per
slot with the section as the brief, so five figures are five sections, not five readings of the
opening; the row keeps the slot name (`figure_2`), so its own review, S3 key and committed path stay
separate. `split_assets` reads the slot per studio answer, from the answer's item link back to
`split_pending_types`: a hero and a figure pending together are two calls, and reading the first
call's slot once for the whole node stored the figure under the hero's type. `build_commit_files` replaces the k-th marker with the `figure_<k>` reference and refuses
the commit when the marker count and the row count disagree. `retire_figures` cancels the previous
draft's `figure_*` rows when an article is re-approved, because a new draft can move or drop a slot;
the hero keeps its approval.

**Placement is part of the asset, and a figure is its section's mechanics.** `derive_asset_plan`
emits an `ASSETS` list — the hero types as `lead`, each `figure_<k>` as `inline` with its section
heading and text — and `split_pending_types` and `build_commit_files` read that field instead of
re-deriving placement from the type name. The commit references the lead at the page's text width
after the opening, and a figure inside a `<figure markdown>` block at the site's inline
`{ width="80%" }`, with the section heading as its alt text; both are Markdown extensions the site
already enables (`attr_list` and `md_in_html`). The figure's brief carries the section and states
that the lead image already carries the article's thesis, so the figure shows the section's own
flow, step or comparison row and never a second overview; it also states the inline reading size —
one idea, labels legible at 80% of the text column, no code text as imagery. `visual_motion_rules.md`
states the page rule: the lead is the one moving asset, a section figure is still. Row 4
(2026-11-19) is the case: its section restated the thesis, so the lead and the figure converged on
one picture.

**Every article commits a 1200x630 link-preview image and its own description.** The link-preview
image is an `og_image` meta asset, never an article marker: `select_article_to_queue` keeps
`REQUESTED_ASSETS` to the body types the Article Creator asks markers for, but adds `og_image` to
the pending check, and `derive_asset_plan` adds `{ SLOT: 'og_image', PLACEMENT: 'meta' }` to every
plan. `split_pending_types` requests it from the studio with the article title in `CONTENT`
and `TITLE` (never the article body), and the article's published URL in `URL`, in its own
session (`blog-<entry>-og`); it goes
through the same Slack asset review as the hero and figures. `build_commit_files` requires exactly
one approved `og_image` row whose content type is `image/png` or `image/jpeg`, commits it at
`docs/img/<slug>-og_image.png`, writes front matter `description:` (the opening prose paragraph,
with markdown and asset markers stripped, cut at a word boundary beyond 200 characters),
`image: /img/<slug>-og_image.png` and `social: cards: false`, and never inserts the card into the
article body. The card is meta/link-preview metadata only, never the article's lead, hero or
main body picture: the body lead is the hero requested from `REQUESTED_ASSETS` and the inline
figures remain the article's explanatory visuals. `social: cards: false` turns off mkdocs-material's generated card and its tags for the page;
`write_repo_files` commits the site's `overrides/main.html` template (owned by the writer through
its comment marker) and adds `theme.custom_dir: overrides` to `mkdocs.yml` when absent. That
template emits `og:title`, `og:description`, `og:url`, `og:image` (absolute, 1200x630) and the
Twitter summary card whenever a page carries `page.meta.image`, and refuses to overwrite a
foreign `main.html`. mkdocs-rss-plugin reads the same front matter for the feed item's description
and enclosure, and the post lane's `POST_MEDIA=BLOG_IMAGE` downloads the page's `og:image`, so
own-blog LinkedIn posts ship the article's card. The site override writes are idempotent; the
existing `overrides/main.html` must carry the marker or the run stops rather than clobbering it.

**Every asset commits on its own item, and identity rides the item link.** The publish chain runs
`plan_asset_uploads` → (`presign_asset_publish` → `asset_publish_url` → `download_asset_publish` →
`asset_bytes_from_download`) → `create_blobs`, one item per asset. An HTTP node that parses JSON
answers with the MCP body alone: the item's `S3_KEY` and path are gone from `json`. So the two
parsers read every answer (`$input.all()`), pair each with its source through n8n's
`itemMatching(i)` — the answer's paired item — and the download step matches its own `S3_KEY`
against the plan. A `.first()` anywhere in this chain shipped one blob for two assets (execution
17163, 2026-11-19); `collect_tree_entries`' count assertion caught it and stays as the regression
detector. `create_blobs` keeps each item (its response is taken as a file), so the tree step pairs
the blob sha with that item's own path rather than trusting the order of the two branches; the blob
API answers `{sha, url}` and no size, so the path, not a byte count, is the identity. The terminal
nodes — `record_published`, `send_published_notification`, `check_ref_retry` — read the row and the
commit sha with `.first()`: the commit fan-in ends the paired-item chain at `plan_asset_uploads`,
which emits new items without a link, so `$('select_article_to_queue').item` throws "Paired item
data … unavailable" *after* the commit has landed (execution 17189, 2026-11-20).

**A row whose assets are all approved publishes when its article is re-approved, instead of failing
the pending check.** The draft branch ended at `read_draft_for_assets` unconditionally, and
`split_pending_types` throws when nothing is pending — so a row reset to `QUEUE` after its article
was cleared, with its only requested asset already `APPROVED`, drafted and was approved and then
died on `every requested asset is already approved for row 3` (execution 16387, 2026-11-10).
`if_assets_pending` now sits between `derive_asset_plan` and the studio: it reads the plan's
`PENDING_ASSETS`, sends a non-empty set to `split_pending_types` and an empty one to
`read_asset_rows_for_publish`, so the run reaches the publish gate instead of throwing. The
`split_pending_types` throw stays as an invariant for a graph edit that bypasses the new branch.

**An SVG commits with an `.svg` extension, which the content type does not give you by splitting it.**
`build_commit_files` derived the extension as `CONTENT_TYPE.split('/')[1]`, and an SVG asset reports
`image/svg+xml` — so the path came out `docs/img/<slug>-svg_wide.svg+xml` and the article referenced
it. Measured by executing the committed node: the same call with `image/png`, `video/mp4`,
`image/gif` and `text/html` maps to `png`, `mp4`, `gif` and `html`, so the slash split was right for
every type except the one now used as the default hero. It is a lookup on the content type with the
slash split as its fallback, and `test_an_svg_asset_commits_with_an_svg_extension` pins it.

**The first published article exposed four defects at once, all in the commit and marker paths.** Run
14228 published the Sympozium introduction on 2026-10-18, and the result was a post whose only image
was an empty file referenced at a path the site does not serve, from a URL that 404s.

- **The fetch branch was inverted.** `plan_asset_uploads` marks an agent asset `NEEDS_FETCH: true`
  (it has an `S3_KEY` and no local bytes), and `if_asset_needs_fetch` sent that **straight to
  `create_blobs` with `FILE_BASE64: ''`**, while the fetch path
  (`presign_asset_publish` → `download_asset_publish` → `asset_bytes_from_download`) hung off the
  *false* output. The run proves it: those three nodes did not execute, and the committed file is
  **0 bytes** — the GitHub API reports `size: 0`, `sha e69de29b…`, git's empty blob. The outputs are
  swapped, and `test_a_raster_is_stored_and_an_agent_asset_is_refetched` used to *pin* the inversion.
- **The reference path was `/docs/img/…`.** `docs/` is the MkDocs *source* directory; the site serves
  from the root, and every hand-written post says `/img/…` (`202609-oss-trojan-horse.md`). The
  committed file still lands at `docs/img/…` — the two are different strings, and `sitePathOf` is the
  second one.
- **The published URL is not the entry's slug.** The site serves
  `https://www.alvsanand.com/blog/2026/10/18/sympozium-when-one-ai-agent-isnt-enough/` while the run
  announced `https://alvsanand.com/blog/2026/10/18/sympozium-when-one-ai-agent-isn-t-enough/`: the
  host is `www.`, and the blog plugin slugifies the **title** — `"isn't"` loses its apostrophe rather
  than gaining a hyphen — so the filename's `202610-` prefix never appears. Both are now built from
  the title and the day.
- **The writer was handed the raw `ASSET_TYPES`.** The row read `svg_wide,svg_wide`; the selector
  deduplicated it to `REQUESTED_ASSETS = "svg_wide"`, but `execute_article_creator` passed the raw
  field, so the prompt said two types and **both drafts carried the marker twice**
  (`['<!-- asset:svg_wide -->', '<!-- asset:svg_wide -->']`). The commit replaced both with the same
  reference — one illustration shown twice — and the gate's "exactly once" check, a model judgement,
  passed them. The entry point now passes `REQUESTED_ASSETS`, and `parse_article` **counts the markers
  in code** (`MARKERS: svg_wide x2`, `… x0`, `… not requested`), because how many markers a draft
  carries is a count and a count is not a judgement.

**The republish exposed a fifth defect one layer below the branch: the fetched bytes were the word
`database`.** Run 14259 (2026-10-19) took the fetch branch correctly, the signed URL served 14,338
bytes, and the published SVG was **8 bytes spelling `database`** (`content-length: 8`, GitHub blob
`ab1891c9…`). n8n is deployed in queue mode, where the default binary data mode is `database`: the
payload lives in the store and the item's `binary.data.data` is the literal placeholder `database`,
with the real handle in `binary.data.id`. `asset_bytes_from_download` base64-encoded
`bin.data` — `Buffer.from('database')` is `ZGF0YWJhc2U=` — so every agent-authored publish would
have committed that word. Read a payload with `helpers.getBinaryDataBuffer`, which is an RPC method
in the task-runner sandbox too, and which Visual Studio's `encode_stills` already used successfully
(run 14342, four stills). The node's guard now also rejects an empty buffer, and
`test_the_fetched_asset_bytes_are_read_from_the_binary_store` executes the committed `jsCode`
against an item shaped exactly like the live one — placeholder in `data`, bytes only behind the
helper. A textual assertion cannot see this class: the old code read plausibly and the JSON was
valid.

**A draft is improved before the human sees it.** `Article Content Writer` runs one improvement
pass between `check_draft_error` and `derive_slug`, and every model turn in it is one call to
`Article Creator`: `build_improvement_context` (one item always; it resolves the draft of record
and **throws** when none exists), `execute_article_aspects` (TASK `aspects`) →
`merge_aspect_findings` → `if_has_findings`, then `execute_article_improve` (TASK `improve`) →
`check_improved_draft` → `switch_improved_ok`. The sub-workflow's aspect request names the task,
the session and the draft; the adapter loads `prompts/article_aspects.json` and its prompt files
from the image and answers one entry per aspect, so the graph holds no aspect id and no prompt
text. `merge_aspect_findings` turns those entries into the one tagged block the improver reads and
the counts the review message names; `if_has_findings` skips the edit when there are no findings
and no feedback.

`execute_article_improve` carries the draft, the merged findings and — on a retry, read back from
`check_improved_draft` — the objective problem into `Article Creator`, whose `build_improve_request`
posts them. The adapter renders `article_improver.md`, runs with `--no-tools`, and writes the
article it returns. `check_improved_draft` counts the budget and the asset markers **in code** —
the twin of `parse_article` — and `switch_improved_ok` retries once with the objective problem,
after which `select_final_draft` is the single convergence node `derive_slug`, `store_draft` and
`draft_to_file` read (nothing else in the lane may read the sub-workflow's answer).
`select_final_draft` keeps the three non-improvements apart: `UNCHANGED` (the answer repeated the
draft), `FALLBACK` (the edit failed the re-check) and `FAILED` (the turn returned no article, or
the request failed), so a failed edit is reported rather than counted as "nothing to apply". The
findings are **advisory, never gates**: the only gates stay the drafting gate, the re-check and
the human, because a judgement gate a drafter cannot read is unfixable by construction (the 14055
lesson) and the pass exists to *apply* judgement, which is only safe on the advisory side.

Both requests inside `Article Creator` carry a long timeout, because one HTTP request now covers
what used to be three serial aspect turns or one whole-draft edit: the aspects call gets
`900000 ms` because the adapter runs its reviewers one after another in one request and each may
spend its 240 s idle window, and the edit gets `600000 ms`. The old model nodes could not: at 120 s
the improver answered `Request timed out` (execution 14450) and fell back to the gate-passed
draft, and the edit completed at 240 s (execution 14468, 1153 words).

**The aspects are a registry, not a graph enum.** `agents/adapters/pi-writer/prompts/article_aspects.json`
lists `structure`, `clarity` and `flow`, each with its prompt file and focus; adding one is an entry
plus a prompt file in the image, and the graph holds no aspect id. Correctness is deliberately
absent — facts, budget and markers stay with the drafting gate and the re-check, so an aspect finding
can never contradict a correctness check. The adapter runs one reviewer turn per aspect and reports
each entry's own error; a reviewer that fails contributes no findings and the rest still run, because
a finding is advice to the edit.

**The audience is one column, four levels, one file.** `article_queue.AUDIENCE` is
`NONE | LOW | MEDIUM | ADVANCED`; blank reads as `NONE`, so no row needs a backfill.
`agents/adapters/pi-writer/prompts/article_audiences.md` is the only copy of what each level means,
and `article_writer_system.md` in the same directory points at the task prompt's Audience section
instead of restating the `NONE` reader. The review, aspect and improve turns read that file from
the image, so no n8n prompt copy can drift from it. `select_article_to_queue` uppercases and trims the cell and **refuses** an unknown
level naming it — a mistyped level read as `NONE` would publish advanced orientation to a general
reader and nothing would ever say so — and the enum exists in three copies by necessity (the
definitions file, that const, and `board_intake.json`'s `defaults.audience`), held together by
tests that fail until all three agree. The board intake writes the default and a person edits
the cell; no model is consulted, because the audience is a person's decision like the board idea
itself.

**The Slack Retry re-enters the improvement pass**, not the drafting call.
`build_improvement_context` resolves the draft of record in this order: `select_final_draft`'s
own last run (a human retry improves the draft the human read, in the same execution),
`execute_article_creator`'s answer (the first pass of this execution), then the `article_drafts`
row (`read_draft_for_improvement`, `alwaysOutputData` so a missing row cannot stop the chain).
The call node's `PREVIOUS_DRAFT` mapping is gone — the sub-workflow now runs at most once per
execution, so it was dead — and the sub-workflow keeps only its internal `parse_article`-based
carry. `IMPROVED` / `UNCHANGED` / `FALLBACK` / `FAILED` / `NONE` and the per-aspect findings count
ride to `notify_article_review`, whose message names them, because the reviewer sees the motion.
`UNCHANGED` is a round whose answer equalled the draft it was given: it is reported rather than
counted as an improvement, and the feedback was not applied. A feedback round that added unverified
blocks also names their count in the review message. A re-presented review resumed in a **later
execution** reaches this via `switch_phase`, where the stored-row source covers it.

**Push order, and it matters.** The writer image goes first: it is now the only place the article
prompts exist, and a graph that posts `task: "review"` at an image that only drafts answers 400,
which the gate reads as a rejection and retries until the bound. Build and pin the digest, wait
for the rollout, then apply both graphs (`article_creator`, `article_content_writer`) in one
`--changes` batch guarded with `--require-edge`. Nothing under `agents/n8n/prompts/` needs
pushing any more: the review, aspect and improver prompts left that directory with the graph
nodes that fetched them.

**The whole article prompt set ships with the writer image, not with the graph.** `article_task.md`,
`article_writer_system.md`, `article_structures.md`, `article_audiences.md`, `article_review.md`,
the three aspect prompts, `article_improver.md` and `article_aspects.json` live in
`agents/adapters/pi-writer/prompts/`; the graph sends a `task`, a `brief` and the draft, and the
adapter renders every prompt from its own copy. So the image and its pinned digest go first: a graph
that posts `brief` against an image that only reads `messages` fails every draft. Both graphs read
the adapter's base URL from `ARTICLE_WRITER_URL`, which the n8n deployment carries. The `AUDIENCE`
column is added to the `article_queue` page by hand before the first append — writing a column the
sheet lacks is [UNVERIFIED] and not relied on.

**The pass is cheap and degrades rather than blocking.** +4 model turns per accepted draft in
the common case (three aspect reviewers + the edit; +1 on an objective retry), sent as two HTTP
requests, the edit skipped when there is nothing to apply. Every payload is prose, so the
queue-mode binary placeholder trap does not apply and the studio's storage rule is untouched. An
aspect turn that fails contributes no findings and the rest run; an edit request that fails is
reported `FAILED` and the gate-passed draft is used; an improved draft that drifts over budget or
drops a marker is retried once and then falls back **recorded** — a failed improvement costs the
improvement, never the draft.

**A chain whose entry edge was replaced is invisible to the isolation check.** Execution 14382
(2026-10-19) improved its draft, ended at `select_final_draft` as `success`, and stored, uploaded
and reviewed nothing: the new improvement chain had replaced `check_draft_error -> derive_slug`
and nothing wired the convergence node to it, while `derive_slug` kept its own outgoing edges so
`test_no_node_is_left_unconnected` counted it as touched. `test_workflow_invariants.py` now walks
every edge type forward from every trigger and fails on any node no path reaches — `ai_*`
sub-nodes excluded, because a model or tool is reached *from* its consumer.

**Firing the entry point with a probe needs care in queue mode.** `executeWorkflow` with
`waitForSubWorkflow: false` can have its child execution marked `crashed` by the queue recovery
before the worker picks it up, and then resumed minutes later — execution 14402 did exactly that,
reaching `waiting` on the review after being reported `crashed`. Read the newest execution again
before firing another, and remember `pick_candidate` resumes the oldest **stale** claim before it
takes the lowest `QUEUE` row: a second probe during a wait drafted row 200, a different pending
idea, because row 2 was already `WAITING_APPROVAL` and, once stale, is what the next run picks.
A test row has to be the only actionable row, and the failure path recorded row 200 as `ERROR`
when the drafting gate rejected its four drafts.

**A stuck entry is resumed before a new one is started, and the four-hour window is the proxy for
"no run is live".** `pick_candidate` preferred a fresh `QUEUE` row, so an entry left `IN_PROGRESS`
behind an unanswered review starved whenever the board kept importing — and the 7-day ceiling then
*cancelled* it rather than completing it. The order is now stale claim, then lowest `QUEUE` row.
The window's cost is accepted and stated in the node: a review a person is still sitting on is
indistinguishable from one whose run died, so past four hours it is re-drafted. The alternative —
asking n8n whether an execution is alive — does not exist.

**A resumed execution's persisted data lags the live one.** After the Slack approval,
`GET /executions/{id}?includeData=true` kept answering `lastNodeExecuted: notify_article_review`
for minutes while the run had already passed `update_article_approved` and reached
`split_pending_types`; the newer checkpoint only appeared once the execution was cancelled
(2026-10-19, execution 14468). Read the execution's `status` and wait, or read
`executionData.nodeExecutionStack`, before calling a resumed run stuck — cancelling a live run on
one stale read loses the phase it had reached.

**The lane is otherwise unexercised by CI.** Nothing here has a live gate: the wiring is
asserted offline in `agents/n8n/scripts/test_article_review_gate.py` and
`test_article_entry_point.py`, and the behaviour was measured by hand on 2026-10-18 — the
over-budget retry that published (13994: 462/400 → 412/400 → 345/400, accepted), the bound
reporting `MAX_RETRIES_EXCEEDED: <the reviewer's own words>` (13892, 13913), the reviewer
carrying the committed rules file verbatim, and the hero marker landing where the writer put it
rather than at `build_commit_files`' fallback position. The publish path itself did run live,
twice — 14228 and 14259 — and each published a defect rather than passing, so the placement is
not the only open half: **no commit has gone out through the fixed path since those fixes**, and
the next real article is its first verification, not a re-test.

Two traps in reading this lane's history. `OVER_BUDGET` is a substring of every export's own
`parse_article` jsCode, so a grep across execution data matches every run including ones that
never drafted — read the node's own `WORD_COUNT`/`PROBLEM`, not the blob. The over-budget cases
are 13849 (1276 against 1200), 13622 (369 against 350) and 13491 (331 against 50); execution
13844, which this change's proposal first cited, is an *authorization* failure in
`create_article_ai` that produced no draft at all.

Separately, this lane's model calls are the least reliable thing in the fleet right now: on
2026-10-18 three of eight runs died in the gateway — `opencode-go/deepseek-v4.1-flash`
answering `Duplicate 'call_id'`, and the `opencode-go/glm-5.3-flash` fallback answering
`Model does not support this protocol`, which makes the fallback useless whenever the primary
fails. Both are `datahub-local-core` LiteLLM settings, not this repository's, and they are why
the numbers above were collected over several runs.

## The post feed

The post feed is the `content_queue` lane: `Content Feed Curator` fills it and `LinkedIn Post
Sharing` drains it one row per run. It publishes on Data and AI, plus the author's own blog. A
source is one of four kinds: a **company** (a subscribed Miniflux feed that is not a person), a
**reference person** (a feed named in `reference_people` in
`agents/n8n/datasets/curator_config.json`, currently 23 people across the two topics),
**community** (the Hacker News front page), or **personal** (the author's own blog,
`alvsanand.com`, named separately in `personal_blog`). The feed list stays in
`datahub-local-core`; the config names which of those feeds are people, so it cannot subscribe a
feed the cluster does not have. Matching is by feed host, which survives a writer linking to an
external article; a platform profile shares that host with every other feed on the platform, so it
also names `feed_url` and is matched by that instead. A feed not named is a company by default.

**A person publishes more slowly, so the window is per kind.** Companies keep `lookback_days` (5);
reference people get `person_lookback_days` (30). The Miniflux query is widened to the larger
window and `fetch_candidates` drops a company entry older than `lookback_days` locally, so a vendor
cannot ride in on a person's window. Hacker News is the community kind, not a person, so its stories
get the company window too and an older front-page story is dropped. Recency still costs the older
post at pre-rank: it is admitted as older, not passed off as fresh.

**Seattle Data Guy is the case that named the defect.** His newest item was 2026-10-15, 13 days
before the run that produced #109, against a 5-day lookback. He therefore contributed zero
candidates every run while a vendor publishing weekly always cleared the window. He is in
`reference_people` under Data now, and the 30-day window admits him. Whether the live Miniflux
instance subscribes him, and what his latest entry is, come from the run's own report rather than
from this file.

**The mix is stated and observable.** `balance.min_person_share_pool` (0.35) reserves that share of
`max_candidates` for reference people before category quotas are filled, so a monthly writer is not
crowded out by vendor frequency. `balance.min_person_share_backlog` (0.35) is reported against the
queue and warns, but does not force an admission the judge rejected. The admitted share is exact;
the backlog share is host-based because the sheet stores the article host rather than the source
kind, so it is the inherited queue's approximation. Hacker News is `community` and counts for
neither side of the admitted share.

**Every run answers "why is this source absent".** `fetch_candidates` seeds one `per_feed` record
per subscribed feed and per missing reference person, carrying `fetched`, `in_window`,
`out_of_window` and `absent_reason` (`not subscribed`, `category excluded`, `no items in window`).
`filter_candidates`, `rank_candidates`, `pick_finalists` and `admit_to_backlog` add their own
counters to the same record, and `build_digest` prints one line per reference person with no
admitted row and the stage that stopped it, plus an admitted `mix by category` line of people,
companies and community rows.

**The personal blog is the author's own work, and the queue exists to distribute it.** The blog
publishes an RSS feed (`/feed_rss_created.xml`, built by `mkdocs-rss-plugin` and the Material
`social` plugin so every item carries a PNG social card) and `datahub-local-core` subscribes it
under the `Personal` category. `fetch_candidates` marks its entries `source_kind: personal`;
`rank_candidates` takes every one before the person floor and the category quotas, and ignores the
host cap; `pick_finalists` forces them into the judge queue; the judge loop skips them
(`pass_personal_finalist`) because there is nothing to select; `admit_to_backlog` writes them
`ORIGIN=PERSONAL`, `PRIORITY=VERY_HIGH` and `POST_MEDIA=BLOG_IMAGE` and lets them past the category,
host and global caps. They are never expired: `build_expire_rows` only touches `ORIGIN=AUTO` and
`build_cancel_rows` skips `PERSONAL`, so the row waits for a slot. `select_article_to_post` sorts a
personal row into the same `PRIORITY`-then-`row_number` order as every other row, with no
newest-first or rotation exemption, and `LinkedIn Post Sharing` downloads the post's
`og:image` and publishes it instead of generating a second image. The 120-day
`personal_lookback_days` is the only bound: a blog post older than four months is not admitted at
all.

**A hand-placed row is never scored.** The judge only ever scores curator candidates, so a row typed
into `content_queue` keeps a blank `SCORE`, is never displaced or expired (`build_expire_rows` is an
`ORIGIN=AUTO` allow-list), and counts against the caps as a manual row. It is taken by the same
order as everything else — `PRIORITY`, then `row_number` — but `priorityOrder[r.PRIORITY] ?? 4`
puts a blank or unknown `PRIORITY` below `LOW`, so a hand row without one waits until nothing scored
is queued. Fill `PRIORITY` when adding it. The one-week ceiling still cancels it if nobody touches
it for `cancel_after_days`; only `PERSONAL` is exempt.

The feed is generated by the blog build, not by n8n: `alvsanand/alvsanand` enables the
`mkdocs-rss-plugin` and the Material `social` plugin, and its `site_url` is
`https://www.alvsanand.com` so the feed's links and the enclosure resolve. Without the social
plugin the feed has no enclosure, and `LinkedIn Post Sharing` falls back to `LinkedIn Image
Creator`.

**Push order.** The blog feed goes first (`alvsanand/alvsanand`), because
`https://www.alvsanand.com/feed_rss_created.xml` 404s until that deploy lands. Then the
Miniflux subscription (`datahub-local-core`, category `Personal`), then this repository's
`curator_config.json` and the workflow apply. A Miniflux feed that 404s is a digest warning,
not a personal source, and the curator's config can name a feed the instance has not
subscribed yet without failing the run.

**The lane's two turns are writer sessions.** `LinkedIn Post Creator` posts the row's values to the
`pi-writer` session with `lane: "post"` and `session_id: post-<hash of URL>` (the article, not the
sheet position — see the row-number trap above); the adapter renders the post
prompts from its own image, draws the format, length and closing once per session, and answers
`<output>…</output>`. A retry continues the same session, so the gate judges the directives the
draft was given; the gate is the same session with `task: "review"`. `parse_llm_output`,
`parse_llm_check_output`, `MAX_TRIES` and `ENABLE_CHECK` are unchanged, and the export holds no
`ai_languageModel` node. The reason is the 2026-09-30 rule pair: a rule the drafter and the gate
share is now one directory in the image instead of two files fetched at run time.

**The writer chooses the form, the row can still pin it.** The draft answers `<form>ID</form>`
beside `<hook>`, from `prompts/visual_forms.md` and its argument-to-form mapping: a sequence, a
mechanism or a failure over time is `story`; a structure is `diagram`; a measured comparison is
`chart` or `data`; one claim is `poster`; a change over time is `timeline`. The post creator writes
it to `VISUAL_FORM` when the row is empty; the hook's `visual` is only the fallback, and a row that
pins a form wins. Row 48 is the evidence: four `ARCHITECTURE`/`diagram` runs failed and the same
content shipped when the row was changed to `story`.

## Content board intake and the queue ceiling

Two queues, one writer each. `Content Feed Curator` owns `content_queue` (the post lane) and a
new `Content Board Curator` owns the board and `article_queue` (the blog lane) — a separate
workflow because the board is a different source with a different failure surface, and putting a
GitHub read and a second sheet's writes inside the feed curator's tuned caps and prompt budget
was the rejected shape. `openspec/changes/add-board-intake-and-queue-ceiling/` is the record.

**The board is issues, not a Project board.** The intake reads the open issues labelled `post`
in `datahub-local/datahub-local` — four today (#79, #80, #91, #95). The installed GitHub node has
**no issue-list operation**: the `issue` resource carries only create/get/edit/lock, and listing
is `resource: repository, operation: getIssues` with the label and state under
`getRepositoryIssuesFilters`. A design that used `resource: issue, operation: getAll` would
connect and never run. An imported row is `ENTRY_ID: gh-<number>`, the title as `TOPIC`, the body
as `DESCRIPTION`, the URL as `LINK`, and the `board_intake.json` defaults — no model is
consulted, because a board idea is a person's decision. Dedupe is `ENTRY_ID` and `LINK`, so an
issue is imported once and **the intake never writes to the board**: no label, comment or close
from this workflow. The article lane moves the card and closes a published issue, which is a
different workflow with its own contract. A pull request returned by the same read is dropped by
its own marker.

**The 7-day ceiling is the row's own clock.** `cancel_after_days` in `curator_config.json`
(`datasets/`) cancels any row still `QUEUE`, `IN_PROGRESS` or `WAITING_APPROVAL` whose
`UPDATE_DATE` is older than a week — one value, read by both workflows. The clock is the last
write any phase made, which is what makes it safe: a live run rewrites `UPDATE_DATE` every phase
and is never a week old, while a run that died mid-claim or an approval nobody answered is. A
board row is fresh by construction, so the ceiling cannot swallow its own import. **Both lanes
write `CANCELLED`** — `content_queue` sets `STATUS=CANCELLED`, and `article_queue` sets both
`STATUS=CANCELLED` and `ARTICLE_STATUS=CANCELLED`, because `pick_candidate` resumes a stale
claim by reading `ARTICLE_STATUS`. The ceiling is deliberately shorter than every hook TTL
(10–60 days), so it, not the TTL, is what actually retires a queued post — watch the curator
digest's depth line.

**One pass owns a row.** `build_expire_rows` keeps the hook TTL, the per-category cap and
displacement, and returns early on any row past the ceiling — measured on the ceiling's own clock,
the row's `UPDATE_DATE`, not the `PUBLISHED_AT` its TTL check uses — so the two passes never write
the same row in one run (two writes, `EXPIRED` and `CANCELLED`, would otherwise race), and no row
escapes both (an old article rewritten recently did, in the first version). Both reads
carry `alwaysOutputData`: n8n does not execute a zero-item node, so without it a quiet board
would stop the chain before the ceiling ran — the same failure shape as a filter emptying a
chain. The intake is **live** (created `RCSPaKMKsckAnJ9B`, active, error workflow wired), and
since the 2026-10-20 backup its committed file is a full export carrying its id and
`activeVersion`, so the two-copy invariant and the rest apply to it like any other workflow.
