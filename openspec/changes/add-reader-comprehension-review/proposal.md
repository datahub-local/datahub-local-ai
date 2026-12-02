# Proposal

## Why

The owner reviewed the rendered Genie Migrate clip and described the same failure three ways:
a scene shows a number or a diagram and says nothing about what it means; the title and the
close carry a sentence lifted from the body instead of the post's point; and nothing in the
pipeline can say whether a reader who is not the author understood it. The clips passed the
review. The owner had to edit the title by hand to "Genie Migration. Your job is not the SQL
but check the data" — a claim the pipeline never held.

The rules explain the output. `agents/n8n/prompts/visual_scene.md` makes the claim line a
ceiling ("the budget is a ceiling, not a target"), so a scene ships with labels only; it also
bans "eyebrow, subtitle, legend, caption", which is the element that would state the meaning.
The title and the close are chosen by the composer from the content body; nothing binds them
to the writer's own take, and the writer never states that take in a form the studio can read.
And the reader does not exist as a role: the vision critic is given the brief, the plan and
the person's feedback, so it judges craft and compliance, never comprehension.
`add-human-story-gate` added the story order and the plan gate, but its critic still reads the
plan the composer wrote — it cannot report what a cold viewer actually took away.

## What Changes

- **Every content scene states its meaning on screen.** The claim line becomes required and
  title-positioned: what the scene shows and what follows from it. A figure sits with the
  claim it supports; a number with its comparison. Labels stay optional and never substitute
  for the line. The copy budget does not grow; the title and close get a twelve-word line
  because they carry no labels.
- **The title is the subject and the take; the close is its outcome.** The post writer states
  the post's take as `<take>` beside `<hook>` and `<form>`, one line of at most twelve words.
  The row carries it as `TAKE`, the studio request carries it verbatim, and the brief carries
  it before the content. The title scene prints the subject and the take; the closing scene
  prints the outcome the take leads to and the Source. Neither is a sentence selected from the
  body.
- **A cold reader reviews the post, the plan and the stills.** A new reviewer takes a reader profile —
  one of the committed audience levels plus an optional role — and works in two turns. The
  recall turn sees only the artifact (the plan's on-screen lines in play order, or the stills)
  and answers what it understood, what it would repeat, what it skipped, and what it expected
  and did not get. The comparison turn gets that recall and the intended take and returns
  findings: where the reader's understanding differs from the take, which scenes were weak or
  least worth the time, and what the content should have said and did not.
- **The findings are corrected before the artifact is offered.** The reader's findings go to a
  correction turn in the same session and the re-render is reviewed again. The reader has its
  own bound (three turns by default, settable up to five), separate from the craft critic's
  three; both critics read the same render and one correction turn carries the union. Reaching
  the bound marks the asset for human review with every open finding named — never a silent
  ship.
- **The approval shows what the reader got.** The asset carries the profile, the recall, the
  comparison and the surviving findings; the Slack approval prints "what the writer meant /
  what the reader understood".
- **The writer's lane gets the take and the same reviewer.** `content_queue` gains `AUDIENCE`
  (blank reads `MEDIUM`) and an optional `READER_ROLE`; the post creator writes `TAKE`. The
  post review reads the post blind first, in a fresh session on the reviewer seat, with the
  directives passed as data — a post whose claim the reader cannot state, or states differently
  from the take, is retried before it becomes the visual's source. In the writer adapter, a
  `reader` aspect reviews the article draft the same way, blind first in a fresh session, and
  the improvement turn applies its findings, bounded at three turns. The automatic one-turn
  article lane keeps its single authoring turn; the reader aspect runs in the aspect lane and
  the audit.

## Capabilities

### Modified Capabilities

- `visual-studio`: a required scene meaning line; the title and close derived from `TAKE`; a
  reader reviewer on the plan and the stills with its own correction bound; the recall on the
  asset and in the approval.
- `content-writer`: a blind-first `reader` aspect in the aspect registry, its findings applied
  by the improvement turn, and the role overlay on the committed audience definitions.
- `linkedin-post-publishing`: `AUDIENCE` and `READER_ROLE` on the post row; `<take>` on the
  post answer; `TAKE` carried to the studio.

## Impact

- `agents/n8n/prompts/visual_scene.md`, `visual_review_composition.md`,
  `visual_review_plan.md`, new `visual_review_reader_recall.md` and
  `visual_review_reader_compare.md`, and `visual_forms.md` where it names the title.
- `agents/n8n/workflows/visual_studio.workflow.json` — `TAKE`/`AUDIENCE`/`ROLE` on the
  contract, the take in the brief and the plan, the two reader turns per plan and render, the
  reader ledger and its bound, the asset record and the approval.
- `agents/n8n/workflows/linked_in_post_creator.workflow.json` and
  `linked_in_post_sharing.workflow.json` — write `TAKE` and pass `TAKE`, `AUDIENCE` and
  `READER_ROLE` to the studio.
- `agents/adapters/pi-writer/prompts/linkedin_post.md`, `linkedin_post_review.md`, new
  `linkedin_post_reader_recall.md`, `article_audiences.md`, new `article_aspect_reader.md`,
  `article_aspects.json`, `session-lib.mjs`, `session-server.mjs` and their tests.
- `agents/n8n/workflows/linked_in_post_creator.workflow.json` — a reader failure fails the
  review and its findings reach the retry; the existing attempt bound is unchanged.
- `agents/n8n/workflows/article_creator.workflow.json` and the `content_queue` sheet — the
  reader aspect needs no graph id, but the columns and the intake do.
- `docs/agent/n8n.md` for the new review order and the two bounds.

## Non-goals

- No new visual type, no carousel, no engagement-metric poller.
- No auto-tuning of prompts from the recall; the findings are applied in the run, not learned.
- No change to the automatic article lane's one authoring turn. Reopening that is a separate
  decision with its own reliability evidence.
- No human-facing comprehension score. The recall is evidence a person reads, not a number.
- No new visual-feedback store.
