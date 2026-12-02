# Design

## Context

The owner's report is one failure with three faces, and the pipeline passed every one of
them:

| What the owner saw | What the rules required | What caught it |
|---|---|---|
| a number or a diagram with no line saying what it means | one claim line of six words, optional; labels may be enough | nothing |
| a title and a conclusion built from a body sentence | the intro names the subject and asks the question; the composer chooses the copy | the plan critic, sometimes |
| "I understood something else" | nothing models the reader | nothing |

`visual_scene.md` is explicit that the budget is a ceiling and that no subtitle may add to
it, so the fixing element is the banned one. The composer plans and renders in one turn, and
the only reader-shaped judgment is the vision critic, which is handed the brief — so it
judges what the author intended, not what a reader gets.

The flow this change builds is drawn in `flow.md`: the plan gate, the render loop, the
writer's aspect lane, who sees what, and the four bounds.

## Decisions

### D1 — The meaning line is the claim line, made required

The fix is not a new copy element. The claim line already exists in the budget and is
optional; it becomes mandatory, title-positioned, and semantic. A scene carries one line
that states what it shows and what follows from it, and labels name elements underneath it.
A scene with labels only is now a finding, and so is a line that is a label ("Kafka",
"3x") or a fragment.

The budget does not grow for content scenes: one line of six words, up to three labels, one
figure. The title and the close are the exception — they carry no labels, so their line may
run to twelve words. The owner's title ("Genie Migration. Your job is not the SQL but check
the data") fits that shape; the six-word content line does not need to.

*Rejected:* adding a subtitle outside the budget. It would make the budget meaningless and
would let a scene carry two text elements competing for the same second on a phone.

### D2 — The take is declared before the clip is authored

A clip's take is the post's claim, not a sentence that happens to be in the article. The
writer already chooses the hook and the form; it now answers `<take>` in the same place. One
line, at most twelve words, a claim with a verb — not the topic, not a question, not the
opening restated.

The take travels as `TAKE` on the row and the studio request, and the brief carries it as a
block before the content, the way the person's feedback and the approved plan already do.
When it is blank, the composer states a take in its plan, and the plan critic judges it
against the post's opening and content. The take is never derived from the body by the
critic.

*Rejected:* letting the plan critic infer the take from the post. It is the same composer
judging its own intent, and the critic is already the thing that approved the fragments.

### D3 — The title prints the take; the close answers it

The title scene is a card: the subject on one line, the take on the next. The take is the
request's when present. The content scenes then carry the mechanism or the trade-off, each
with its meaning line.

The close is not a second title. It states the outcome the take leads to — what follows for
the reader — and prints the Source on the same frame. A close that repeats the title, prints
a generic closer, or lifts an unrelated sentence is a finding. A clip whose content states no
outcome prints the Source alone, as the close rule already requires.

### D4 — The reader is asked blind, then compared

A reviewer that is given the brief reports the brief back. That is why the recall and the
comparison are two calls:

1. **Recall.** The reviewer is told the reader profile and given the artifact only. For a
   plan: the on-screen lines in play order and the close, with the subject, question, arc and
   brief withheld. For a render: the stills, with no brief, no plan and no post.
   It answers, in the reader's words: what this is about, what it now believes, what it would
   repeat, what it skipped, what it expected and did not get. A recall that cannot name the
   subject or the claim is the strongest finding the pass can produce.
2. **Compare.** A text-only turn over that recall, the intended take and the person's
   requirements. It answers whether the recall matches the take, which scenes were weak or
   least worth the time, what the artifact made the reader believe that the content does not
   say, and what it should have said and did not. Findings use the existing review protocol
   (severity, `where`, `what`, `quote`, `fix`).

Both turns are one review round. The comparison is text-only, so the cost per round is one
vision call plus one text call (or two text calls on the plan).

Both turns are also isolated from the authoring session. A recall cannot be a turn in the
session that wrote the artifact: the Pi transcript and the composer's session carry the brief,
the post and the feedback, so the model would "remember" what it was meant to say even when
the prompt omits them. The recall and comparison are fresh calls — stateless in the studio, a
fresh session in the writer adapter, on the reviewer seat — and only the correction turn
returns to the session that owns the artifact.

*Rejected:* moving the reader into the authoring prompt as a subagent task. It looks cheaper —
one loop inside the agent, no new review turn — but the isolation becomes model-controlled:
the parent composes the subagent's prompt and can leak the take, the post or the source, and
nothing can prove it did not. The vision rule also requires a model other than the authoring
one, and a subagent of the author is the author's model. The stills do not exist until after
the composer's turn, the review turns already run with tools disabled, and the bound, ledger
and approval findings would move into the transcript, where n8n cannot enforce them. The
correction turn is already in the agent's session, which is the part that makes the advice act
on the artifact; the blind recall is the part that must stay outside it.

*Rejected:* one prompt with the intent appended after "first say what you understood". The
model reads the whole prompt before it answers; the recall would be primed.

### D5 — The reader has its own bound; the render is shared

The reader's findings are not advice on the asset: they are a correction turn, in the same
session, before the asset is offered. The reader loop is bounded separately at three turns
(default; settable up to five), because the craft loop's three are spent on geometry and
copy and would otherwise crowd out comprehension. The two critics read the same render, and
one correction turn carries the union of their open findings, ordered by severity, so the
common case is not six renders.

The existing ledger rules still apply to the reader: an unreadable answer is not a pass, a
finding seen twice stops spending turns, and severity 3 never starts one. Reaching the bound
ends the loop with the findings recorded and `NEEDS_REVIEW` set; the approval names them. An
asset never auto-approves past an open reader finding.

The plan gate is text-only and cheap: the reader's plan verdict joins the plan critic's
verdict on the same plan, and one revision round carries both. It does not get a third
budget.

### D6 — The reader is a comprehension witness, not a taste judge

The reader may report that it skipped a scene or found it uninteresting; it may not report
that it would have designed the scene differently. A finding must name the fix and must keep
the content's claims and the person's requirements. An omission the content deliberately
makes — a term the audience level assumes, a detail the person removed — is not a defect; the
comparison turn receives the person's requirements and the audience level so it can tell the
two apart.

The recall is evidence, not a verdict: it is recorded whether the review passes or fails, so
a person sees what a reader got even when every check is green.

### D7 — The profile is a level plus an angle

The level (NONE/LOW/MEDIUM/ADVANCED) stays the axis of what may be assumed. A role is free
text naming the angle — data engineer, platform SRE, analytics lead — and never replaces
the level. The definitions live in the one committed file the article lane already uses,
`agents/adapters/pi-writer/prompts/article_audiences.md`, extended with a roles section; the
studio fetches the same file through `DownloadTemplate`'s `repo_path`, so there is no second
copy in `agents/n8n/prompts/`.

A post row's blank `AUDIENCE` reads `MEDIUM`, not the article lane's `NONE`: a feed clip is
watched by someone in the subject's area, and a general reader is a deliberate choice, not a
blank cell. An unknown level fails the row by name before drafting.

### D8 — The writer's reader aspect runs where aspects run

The automatic article lane is one authoring turn by an explicit earlier decision: the aspect
pass, the edit and the re-check were removed from it after three of six failed runs failed at
those seams. This change does not reopen that. The `reader` aspect is declared in
`article_aspects.json` like the other aspects and runs in the aspect lane and the audit, with
the improvement turn applying its findings and the aspect re-running, bounded at three turns.
Its two turns run in a fresh session on the reviewer seat, not the entry's; the improvement
turn is the one that returns to the entry's session.

For the post lane the take and the post's own reader pass are the writer-side gate; the
visual's reader review is the comprehension gate for the clip.

### D9 — The post is read blind before its take is trusted

The post is the visual's source: a post whose claim a reader cannot state will produce a clip
about the wrong thing, whatever the studio does with the take. The post review therefore runs
the same two turns — a recall on the post text and the profile, without the URL, the article,
the hook, the variety directives or the person's feedback; then the review with that recall, the
take, the post, and the resolved directives and rules as data. Both turns run in a fresh
session on the reviewer seat; the post's session carries the draft only. A recall that cannot
state the claim, or states one the take does not, fails the review, and its findings go into the
retry feedback. The post lane's existing attempt bound is unchanged; the reader adds one text
call, not a new budget.

## Interfaces

### Studio request

`TAKE` — one line, optional; `AUDIENCE` — a declared level, optional, blank reads `MEDIUM`;
`ROLE` — free text, optional. Same contract on the webhook, the form and the sub-workflow
call. The post lane passes all three from the row.

### Plan

The plan gains `take` (the composer's take when the request carries none) and keeps
`subject`, `question`, `scenes[].line`, `close.line`, `close.source`, `arc`. The title scene's
line is `subject` plus `take`; a plan whose title/close does not carry the take is failed by
the plan critic before a render is paid for.

### Reader recall

```
{"about":"...","belief":"...","repeat":["..."],"skipped":["..."],"expected":["..."],
 "scenes":[{"scene":3,"read":"..."}]}
```

A plan recall names the scene; a render recall names the still. The plan recall is the script
test: the lines alone, in order, either state the argument or they do not.

### Reader comparison

The findings use the review protocol and add the comparison:

```
{"verdict":"fix","matched":["..."],"missed":["..."],"weak":["..."],
 "uninteresting":["..."],"unsaid":["..."],
 "findings":[{"id":null,"severity":1,"where":"still 3","what":"...","quote":"...","fix":"..."}]}
```

### Post

The draft answers `<take>...</take>` after `</output>`, beside `<hook>` and `<form>`. The
adapter returns `post.take`; an absent tag leaves `TAKE` empty and the composer's plan take is
used. An over-long or topic-shaped take is a post-review failure, not a parse error.

## Risks

- **The reader can be wrong.** It is one model's recall, not an audience. The comparison names
  the evidence (which still, which line) and the person's approval shows the recall beside the
  take, so a false negative is visible, not hidden.
- **The reader can be agreeable.** The blind recall is the mitigation; a recall that parrots
  the take is itself suspicious, and the comparison must quote the artifact.
- **Cost.** One vision call and one text call per render round, plus one text plan round. The
  craft loop already pays a render per round; the reader adds no render until it demands a
  correction.
- **Separate bounds can extend a run.** Worst case is three reader renders and three craft
  renders; the shared render and the union correction turn keep the usual case at three.
- **The writer's automatic lane does not run it.** A draft can still reach human review
  without a reader aspect; the on-demand audit is where the recall lives until the owner
  reopens the one-turn rule.
- **The new column needs intake work.** A blank level reads `MEDIUM`, so existing rows keep
  working, but the sheet and the intake must accept the column before the writer can write it.
- **The reviewer seat can silently fall back.** The writer adapter already splits
  `MODEL_MAIN_NAME` and `MODEL_REVIEWER_NAME` (2026-11-29); if the deployment stops setting the
  reviewer name, every judging turn rides the drafter's model and the independence claim is
  false. Task 7.6 probes the pod for both.

## Open Questions

- Should the recall rank the plan options and choose the storyboard a cold reader grasps best,
  instead of reviewing the one the plan critic picked? Cheap to add at the options stage; it
  is not in this change.
- Should the post reader's recall be shown in the post's Slack approval, beside the take, the
  way the visual's is? It is recorded on the answer today.
- Does a role need a closed list? Free text is the current answer; a closed list would make
  the profile reproducible across runs.

## Definition of Done

- Every content scene in a rendered clip carries a meaning line; a scene with labels only, or
  a line that is a label or a fragment, is a finding in the plan and still reviews.
- The title scene prints the subject and the take, and the close prints the take's outcome and
  the Source; a body fragment is a finding in both reviews.
- The post writer answers `<take>`, the row carries it, and the studio brief and plan carry it
  verbatim; a blank take falls back to the composer's plan take, never to a body sentence.
- A cold reader's recall is recorded for every reviewed plan and render, and the comparison
  names the gap against the take, the weak scenes and the missing content.
- The reader's findings drive correction turns in the same session, bounded at three (up to
  five), and an unfinished loop sets `NEEDS_REVIEW` with every open finding named at the
  approval.
- The approval shows the profile, the recall and the comparison beside the asset.
- A post row carries `AUDIENCE` (blank `MEDIUM`) and optional `READER_ROLE`; an unknown level
  is refused by name; the studio request carries both.
- The post review reads the post blind first; a recall that cannot state the claim, or states
  one the take does not, fails the post and its findings reach the retry.
- The writer's `reader` aspect is in the registry, blind first in a fresh session on the
  reviewer seat, applied by the improvement turn, bounded at three; the automatic article lane
  still takes one authoring turn.
- `openspec validate add-reader-comprehension-review --strict` passes; the adapter tests pass;
  the labelled runs replay with their comprehension failures named.
