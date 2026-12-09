# Design

## Context

`visual_types.json` declares `svg`, `svg_wide`, `figure`, `poster_gif`, `tiles*`, `sketch*` and
`launch_card` as single-frame artifacts (`introScene` absent or false), and `animation*` and `deck` as
sequences. The plan turn never reads that. `parsePlan` requires `scenes[]`, each scene's `transition`,
and a `close`; `plan.md` asks for three to five content scenes; `visual_scene.md` demands a progress
line "on every video and GIF" but is silent about an animated SVG. A blog hero is therefore planned
as a clip it cannot be.

## Decisions

### D1 — Mode, not a form and not a registry field

The mode is derived by the caller from what the request and the type already declare:

```
sequence = format === 'html'            // a deck is slides
        || Number(SCENES) > 0           // the caller asked for a sequence
        || (form ? form === 'story'     // a chosen form decides before the type does
                 : INTRO_SCENE === true); // no form: the type says which it is
ambient  = otherwise
```

This is one expression, no data migration, and every type keeps working unchanged. It also means an
ambient type whose composer picks `story` becomes a sequence — hence the workflow derives the mode
again beside each plan body instead of trusting the first derivation.

*Rejected:* a `form`-like registry field (`motion: ambient|sequence`). It is the same information in a
second place, and `introScene` already carries it for every type that needs it.

*Rejected:* adding `ambient` (or `poster_animated`, `infographic`, `before_after`, `carousel`) to the
form vocabulary. The vocabulary is composition; motion is the axis this change adds. A new id would
mean five copies of the enum (`session-lib.mjs`, `plan.md`, `normalize_input` FORCES, two `VOCAB`
arrays in the workflow) for no new composition rule, and `manga`/`retro` and `sketch`/`diagram` are
already the vocabulary's real duplication — style, not shape.

*Rejected:* skipping the plan stage when the type is not a sequence. Two lines in the graph, but it
removes the plan gate from the assets the form/plan change just added it to, drops `PLAN` from the
asset record, and leaves `poster_gif`/`tiles`/`sketch` — mp4, one frame — still storyboarded as clips.

### D2 — The `scenes` array keeps its name

In ambient mode a `scenes` entry is a **part** of the one page: `n`, `part`, `line`, `device`,
`motion`. Renaming the array would touch `parsePlan`, `parsePlanOptions`, the two critics' schema and
the asset record for no behavioural gain. The prompts call it "parts" in ambient mode; the JSON key is
named as debt in `plan.md`.

`transition` is not required in ambient; `close` stays required and means the page's last line plus
its Source. `beat` is accepted as `part`, because a model answering in the sequence vocabulary should
not cost the whole plan gate.

### D3 — Unreadable stays unreadable

An ambient plan missing `part`/`line` is rejected the same way a sequence plan missing `beat` is: the
plan-options stage falls back to the first valid option, and the single-plan path sets
`PLAN_ERROR`/`NEEDS_REVIEW`. The mode does not add a second tolerance path.

### D4 — A one-page figure is read, not watched (2026-12-09)

The mode fixes the plan's shape; it does not fix the page's grammar. The last two published posts
are ambient-correct and still read as slides:

- `run-your-first-sympozium-agent-with-kubectl-svg_wide.svg` is a keynote build: an eyebrow chip and
  a second headline, two captioned columns, six mini-title cards, a footer take-away band, and an
  entrance whose last informational element (the status write-back arc) lands at 3.6 s. A 14 s
  `camdrift` transforms the whole canvas, text included, forever.
- `choosing-between-dbt-v1-and-dbt-v2-svg_wide.svg` adds slide chrome: `01 / 02 / 03` counting cards
  the reader sees at once, four viewfinder corners, a 9 s scan crossing every card, and a footer
  strip that states the post's closing verdict. It re-renders the markdown table directly above it
  (~95 words on canvas). At the ~600 px the column shows, its 11–13.5 px labels render at 4–6 px.

These are prompt rules, not a code path: a reader gives a figure 2–3 seconds and never serves it
after that.

- **The content moves for the whole length.** A one-scene composition animates its own subject —
  arrows travelling between nodes, a graph drawing and replaying, a mechanism's parts cycling. A
  static page with a sheen or a camera drift is a still card and a finding.
- **The text is at rest and readable inside two seconds**; settled text never moves, and no sweep
  crosses a label. `visual_motion_rules.md`'s "nothing fully stops" and camera move are scoped to
  the content for a one-page artifact.
- **One scene, no cuts**; nothing waits for another part to finish.
- **25 words** on the page besides labels and the Source, no element over six; smallest type ≥ 1.6 %
  of canvas width (~20 units at 1280).
- **No deck chrome**: part numbers, category eyebrow, viewfinder corners, footer verdict.
- **Show the mechanism**, not the table, the list or the post's conclusion.
- **One moving visual per article** — the lead; section figures are still (already in
  `visual_motion_rules.md`; the dbt post's inverted placement came from a hand fix, `ec79b54`, not
  the lane).

The 19216 render is the evidence for the first rule: a `poster` chosen from the card for a 30 s video
became a full page of copy — headline, diagram, four gate rows, a tail and a close — with only a
sheen and a glow moving. A one-scene poster is legitimate at any length; a still card is not.

*Rejected:* a taller canvas or a still-only blog figure. The width is a lane/format decision and the
owner asked for ambient motion; bound the motion instead of removing it.

*Rejected:* banning the dark palette, Space Grotesk/JetBrains Mono, or sheens. Those are the site's
look, not checkable defects.

*Flagged, not fixed:* the dbt `figure_1` timeline asserts the Fivetran merger, Fusion beta and
specific version dates that the post's body and Source never state. That is the existing
claim-fidelity rule, not a visual one, and it needs the drafting/ledger path.

*Flagged, not fixed:* the dbt post leads with the still and keeps the animated hero mid-article. The
motion rules say the lead is the only moving visual; that post was reordered by hand after publish.

## Risks

- **Stills.** An ambient SVG is sampled by the existing SMIL bounds or a uniform grid; the critic must
  not read staggered entrances as cuts. The review prompt is edited to judge parts, not scenes.
- **`poster_gif` and `tiles` change plan shape.** Both are one frame by definition, and the spec
  already says `tiles`/`sketch` declare no scene plan, but their stored `PLAN` JSON changes on the
  next retry. That is the fix, and it should be named in the approval.
- **Five copies of the form vocabulary, and a stale `FORCE` enum in the spec** (`launch` and `sketch`
  are live and unlisted). Flagged, not fixed here.
- **No code-node test exists any more.** `agents/n8n/scripts/test_code_nodes_parse.py` was removed; an
  edited `jsCode` must be extracted and `node --check`ed by hand.

## Verification

- `node --test 'agents/adapters/pi-render/test/*.test.mjs'` (CI's command; there is no `npm test`).
- `openspec validate add-ambient-plan-mode` and `openspec validate --all`.
- `tidy_workflow.py` on `visual_studio.workflow.json` (no node moved).
- Each edited `jsCode`: `node --check` inside an async wrapper.
- Manual: `svg_wide` and `figure` produce ambient plans and a single-page render with no progress
  line demanded; `animation_linkedin_video` still produces a sequence (regression).
