# Proposal

## Why

Owner, 2026-12-09: "I want animated poster/diagrams. For example, for blog post animation with
scenes/slides does not make sense."

The form vocabulary already says this. `agents/n8n/prompts/visual_forms.md` defines `poster` as "one
page ... it is one card, not a sequence", and only `story` is defined as scenes that follow one
another. Thirteen of the fourteen forms are one frame. But the plan contract does not know that:
`session-lib.mjs` requires every plan to carry `scenes`, every scene to carry a `transition`, and a
`close` that is "the last thing on screen", and `prompts/plan.md` says a video carries three to five
content scenes. The brief then hands that plan to the authoring turn unchanged, so `svg_wide` and
`figure` — both `form: diagram`, both a single 16:9 page — are storyboarded, and reviewed, as a clip.
Execution 18405 chose `story` for a post; the owner rejected the render, and a scene-plan hero is the
same defect on the article lane.

The missing axis is not composition, it is motion: a plan is a sequence of scenes **or** one frame
whose parts settle in place. Every existing type already says which it is — `introScene` is declared
by the three animated feed types and the deck, `SCENES` is a caller's explicit request, `story` is
the only sequential form — so the studio can derive it and nothing in `visual_types.json` moves.

## What Changes

- **The plan turn takes a mode**, `sequence` or `ambient`, derived by the caller:
  `format === 'html' || SCENES > 0 || INTRO_SCENE === true || form === 'story'` → `sequence`;
  everything else → `ambient`. The model never returns the mode; the parser stamps it, as it already
  normalises `form`. A plan read without a mode is `sequence`, so every existing call keeps its
  behaviour.
- **An ambient plan describes one page**: its `scenes` entries are parts (`n`, `part`, `line`,
  `device`, `motion`) with no `transition`, and `close` is the last line the page prints with its
  Source, not a following slide. `question` is read as the question the page answers, `arc` as how it
  reads from first line to close. `beat` is tolerated as `part` so a model that answers in the
  sequence vocabulary is not rejected.
- **The two plan prompts, the two plan-option instructions and the two critics carry the mode**, and
  `visual_scene.md` stops demanding a progress line from an animated SVG (it is neither a video/GIF
  nor a still).
- **A one-page form is one scene whose own content moves.** Every form option must carry motion for
  the artifact's whole length — a sequence of scenes, or one scene whose arrows travel, graph draws
  or mechanism cycles. A still card with a sheen is not an option, and the chosen form decides the
  plan mode: `story` is a sequence, any other chosen form is one scene, whatever the type declares.
  Execution 19216 picked `poster` for a 30 s video and shipped a dense page that barely moved; the
  card did not say a one-scene composition has to animate its own content.
- **The page's grammar is stated where the model reads it**: text is placed and readable within two
  seconds and never moves, the content keeps moving for the whole length, the page carries at most
  25 words besides labels and the Source, no deck chrome, and it is legible at the column width it is
  shown at. The motion rules' "nothing fully stops" and camera-move rules are scoped to the content
  on a one-page artifact.
- **The published alt text stops naming the asset.** A lead image's alt is the article title, not
  `"<title> - svg wide"`; a section figure's alt stays its heading.
- **The workflow derives `PLAN_MODE` twice** — in `build_author_brief` and again where each plan body
  is built — because a composer may pick `story` on an ambient type, which is a sequence.

No form is added, removed or renamed. No registry field is added.

## Capabilities

### Modified Capabilities

- `visual-studio`: a plan is a sequence or one frame; the mode is the caller's; a one-page figure is
  read, not watched; the vocabulary names each form's temporal shape; the critics judge the plan it
  was given.
- `content-writer`: a lead is placed before the first section at column width, a figure inline at the
  site's width, and alt states the figure rather than the asset.

## Non-goals

- No new visual type, no new form id, no change to `visual_types.json`.
- No change to the article lane's request: it still asks for `svg_wide` and `figure`.
- No trigger-level `MODE` parameter. A caller that wants a sequence on an ambient type today asks for
  `SCENES` or pins `story`; a `MODE` pin is a separate decision.

## Impact

- `agents/adapters/pi-render/session-lib.mjs`, `session-server.mjs`; `prompts/plan.md`, `plans.md`,
  `forms.md`; the adapter's two test files.
- `agents/n8n/prompts/visual_forms.md`, `visual_scene.md`, `visual_review_plan.md`,
  `visual_review_plans.md`, `visual_review_composition.md`.
- `agents/n8n/workflows/visual_studio.workflow.json`, both graph copies.
- `docs/agent/n8n.md`.
- Live apply needed for the workflow; ask first.
