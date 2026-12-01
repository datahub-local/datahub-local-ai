# Design

## Context

Execution 17958 is the gate finding. The post announced that Genie Migrate for Lakehouse
is generally available and listed seven sources, a check-and-revise loop, lineage-aware
conversion, 90%+ files correct per source and 25% less median migration time. The studio
rendered a 6-second `poster_gif` whose headline was "Review, not rewrite.", with the GA
only implied by a subline. The form came from `NEWS_REACTION`'s registry default
(`visual: {form: "poster", scenes: 0}`) and the type pinned it (`poster_gif` declares
`form: poster`), so neither the content nor a second reading could change it.

The current plan gate is one turn: `build_plan_brief` → `execute_plan` (`task: plan`) →
`parse_plan` → `review_plan` → `parse_plan_verdict` → approve/retry once → author. The
composer picks the form and the storyboard inside the same JSON, and the critic judges the
single plan it receives. There is no stage that proposes **which kind of visual** the
content needs, and no stage that proposes **more than one storyboard** for that kind.

## Decisions

### D1 — Two stages, each with options

The studio gains two text-only stages before authoring:

1. **Form options.** The composer returns 2–3 candidate forms from `visual_forms.md`, each
   with `id`, `form`, `why` (one line on why the content needs that shape) and `sketch`
   (one line on the composition). The forms are the vocabulary the plan schema already
   validates (`story`, `diagram`, `chart`, `data`, `poster`, `timeline`, `code`, `ui`,
   `quote`, `launch`, `sketch`, `manga`, `retro`, `tiles`).
2. **Plan options.** For the chosen form, the composer returns 2–3 structured plans, each
   the existing plan object with an `id`. The plan critic ranks them and names one; the
   chosen plan is the one the authoring turn renders.

Both stages are one composer call and one critic call. The form stage also has one human
card: the critic's recommendation is the default, and a six-hour wait makes the person's
pick the decision. The options, the chosen option and the fallback flag travel on the
asset so the choice can be read back without the execution record.

### D2 — A critic recommends; the human picks the form (amended 2026-11-30)

The form critic ranks the composer's 2–3 candidates and names one as the recommendation.
The recommendation is not final: `notify_form_options` builds the card's text and
`FORM_CHOICES` (the recommendation first, padded to three from the vocabulary), and
`pick_form` is the retry lanes' `sendAndWait` card (`responseType: customForm`, one *Pick
the form* button, radio options over `FORM_CHOICES`, six-hour `limitWaitTime`). A pick wins;
a timeout passes the input item through with no `data`, so `parse_form_submission` keeps the
recommendation and the run records `FORM_TIMEOUT`. The workflow never blocks forever. The
plan receives the chosen form.

The plan critic still picks the storyboard; only the form decision was moved to the human.

*Rejected (original):* a critic-only pick — "the human's leverage is better spent on the
final asset". Execution 18165 overturned it: the writer pinned `data`, the plan critic
approved a plan that recited the article's figures, and the owner rejected the finished
video ("visually right, content not what I want"). The form is upstream of everything that
follows, so it is the one place a click changes the outcome cheaply.

*Rejected:* a wait-node form link. Only `$execution.resumeFormUrl` carries the wait's
signature (a hand-built `/form-waiting/<id>` renders "invalid token"), and the owner asked
for a button. *Rejected:* custom Slack block buttons, which need a Slack Trigger and app
interactivity wiring this credential does not carry. The `sendAndWait` form is native, has a
deadline and needs no app change.

### D3 — The type's form and a human row pin skip the form stage

A type that declares `form` (e.g. `svg_wide` → `diagram`, `poster_gif` → `poster`) has
already chosen the shape; the form stage is skipped. A non-empty `FORCE` from a human row
pin also skips it. The form stage runs only when neither exists (`FORCE=auto`, type form
empty), so the article's `svg_wide` and `figure` visuals keep their declared form.

### D4 — The writer's form is a hint; the post lane owns the type

`VISUAL_FORM` from the post writer is passed to the studio as `SUGGESTED_FORM`. It is one
signal the form critic reads, not a force. A missing `<form>` tag, or an id the brief's
list does not carry, is no hint rather than a failed post: the adapter returns an empty
form and the studio's form stage decides, so a model omission cannot take the post down. The post lane stops writing the writer's
`VISUAL_FORM`/`SCENES` back to the row: a non-empty row cell is then a human pin, not a
writer auto-write that becomes a pin on the next run. `update_hook_columns` keeps writing
`HOOK` only.

For `POST_MEDIA=ANIMATED` the post lane requests `animation_linkedin_video` (30 s, 4:5)
rather than mapping `VISUAL_FORM=poster` to `poster_gif`. The 6-second poster remains a
supported type for an explicit request, but it is no longer what the `NEWS_REACTION`
default silently selects.

### D5 — A failed stage falls back to the first valid option

An unreadable composer answer, a choice id that names no option, or a critic that answers
nothing leaves the first valid option as the result and sets `OPTIONS_FALLBACK=true` on the
asset. The media approval names the fallback; the render is not blocked. The fallback does
not set `NEEDS_REVIEW`: that flag means the review did not run or has open findings, and
overloading it made the approval report an unreviewed render when the review had passed.
This mirrors `parse_verdict`'s unread-answer rule: a stage that could not decide is not
reported as a clean decision.

### D11 — The form options say what to show, not just the shape (2026-11-30)

The studio now receives the article markdown as `SOURCE`, passed by the post lane from
`download_content`, beside the post text. Each form option carries a `focus`: one line
naming the section, feature or measurement from the source to show, in the source's own
words. The options differ in what they show, and the shape follows the focus. The card
lists each option's focus and why. The chosen focus is carried as `CONTENT_FOCUS` to the
plan stage, which writes every storyboard to it; the plan critic checks the plan shows that
focus. The approval names it.

The last Genie render is the evidence. Row 49's 18389 video told the post's "bottleneck moves
to validation" argument, while the owner wanted the article's "Your entire migration in one
place" section and its capabilities. The studio never saw the article, so the form options
could not offer that section. The source passthrough is the fix; the focus makes the choice
explicit, and the human picks both the content and the shape on one card.

### D12 — A retry keeps the form and focus (2026-12-01)

A human retry corrects the asset it rejected. The retry cards now carry a `Form` choice:
*Keep the current form and focus* (the default) or *Choose a new form or focus*. Keeping
sends the rejected asset's `FORM` as `FORCE` and its `CONTENT_FOCUS` beside it, so the
studio skips the form card and buys storyboards for the same form and focus. Choosing
clears both, so the form stage runs and offers new candidates. A first authoring turn sends
neither and behaves as before. The post lane reads the previous asset from
`check_animation_result` through `build_retry_feedback`; the article lane records
`FORM`/`CONTENT_FOCUS` on each asset in `split_assets` and `split_pending_types` pins the
matching slot.

The case is post lane 18400. Studio 18405 chose `story` for "the bottleneck moves to
validation"; the owner rejected the render, and the retry 18449 re-ran the form stage and
offered the shape again, then 18460 was waiting at `pick_form` for the next one. The form
was already decided twice before; asking again costs a click on every correction and lets
the shape drift when the person only meant to fix the copy.

*Rejected:* skipping the card by leaving `FORM` empty on every retry. The single-plan path
would then choose a new form and focus silently, which is the same drift with no click.
The pin has to carry the previous decision, not drop it.

### D6 — The article text is untouched; its visuals get the plan options

The article outline already offers three shapes with section lists. It is unchanged. The
article's **visuals** are agent types rendered by Visual Studio: `svg_wide` and `figure`
declare a form, so the form stage is skipped, but the plan-options stage runs and gives
their diagrams multiple storyboards. The same applies to a caller's pinned `FORCE`: the pin
is the fixed form, so the form stage is skipped and the plan-options stage runs with it.
`if_needs_form` owns only the form-stage gate; its false branch goes to
`if_plan_options_start`, which starts the plan-options stage when a first authoring turn has
a fixed form (`FORM` non-empty or `FORCE` not `auto`) and otherwise routes to
`if_needs_plan`. The single-plan path starts there only when a stage could not decide; a
correction turn or an approved/exhausted plan goes straight to authoring. That is the same
gate, applied where the studio owns the composition.

## Graph

```
build_author_brief -> if_needs_form
if_needs_form --(true, no form, FORCE auto)--> build_forms_brief -> execute_forms
  -> parse_forms -> review_forms -> parse_form_choice -> if_form_options
  --(true)--> notify_form_options -> pick_form -> parse_form_submission
  -> if_plan_options_start
if_form_options --(false)--> if_plan_options_start
if_needs_form --(false)--> if_plan_options_start
if_plan_options_start --(true, form fixed or picked)--> build_plans_brief -> execute_plans
  -> parse_plans -> review_plans -> parse_plan_choice -> if_plan_options
  --(true)--> build_author_brief
if_plan_options_start --(false)--> if_needs_plan
if_plan_options --(false)--> if_needs_plan
if_needs_plan --(true)--> build_plan_brief -> execute_plan -> parse_plan
  -> review_plan -> parse_plan_verdict -> if_plan_ok/if_plan_retry -> build_author_brief
if_needs_plan --(false)--> execute_author
```

`parse_plan_choice` sets `PLAN_APPROVED=true` and the chosen `PLAN`/`FORM`; the re-entered
`build_author_brief` then skips the plan gate and reaches `execute_author`. The correction
turn (`REVIEW_ROUND > 0`) still skips both stages.

## Risks

- **Latency.** Two extra text calls per agent asset, each returning 3 options. The composer
  calls are plan-sized, not render-sized; the critic calls are short. Expect 1–3 minutes,
  not another 14.
- **The form card can hold a run for six hours.** The stale-claim/expiry regime already
  bounds an unanswered row, and a timeout resumes on the recommendation, so this adds a
  wait, not a new failure mode.
- **The asset record is the approval's source.** `FORM_OPTIONS`, `FORM_CHOICE`,
  `PLAN_OPTIONS`, `PLAN_CHOICE`, `OPTIONS_FALLBACK`, `HUMAN_FORM` and `FORM_TIMEOUT` must
  reach the asset, not just the authoring brief; `check_animation_result` reads them to
  name the chosen form and plan and to flag a fallback. A fallback is not a review failure:
  `NEEDS_REVIEW` stays the review's own state.
- **Tokens.** Three plans in one answer is roughly three times the plan tokens. The plan is
  text; the cost is bounded by the plan prompt and the option count.
- **Choice quality.** The critic can pick a bad option. The existing plan critic's checks
  (person's requirements, arc, one idea per scene, close, metaphor) are the ranking rubric;
  an unreadable answer falls back and is marked, never silently passed.
- **Data cleanup.** Rows written by older runs may hold a writer's form in `VISUAL_FORM`.
  A non-empty cell is read as a human pin after this change; the migration is to clear
  those cells once, then a human edit is the only way a pin appears. Measured on
  2026-11-30: 51 of 102 `content_queue` rows carry a writer-era value, including row 49
  (`WAITING_APPROVAL`, `story`/`2`); only the current `QUEUE` row 95 is blank. Published
  and canceled rows are inert, but any row that can still run must be cleared first.

## Open Questions

- Should the form options include **asset types** as well as forms (e.g. 6 s poster vs
  30 s video), or stay composition forms inside a caller-chosen type? This design keeps the
  type the caller's: the post lane always asks for the 30 s video.
- Three options for both stages, or two for forms and three for plans? This design uses
  three for both; the composer may return two when the content clearly admits only two.
