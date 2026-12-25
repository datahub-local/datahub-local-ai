# Design

## Context

Visual Studio already has one agent-authored still at the link-card ratio:
`launch_card`, a `png` at `1.91:1` sampled from the final frame of the composer's
composition. That render path needs no new code; the gap is a shape that does not
carry the `poster` or `launch` definition. Choosing a type is choosing its shape:
the registry's `form` field is applied ahead of the caller's `FORCE`, so a type
that pins `og_image` cannot fall back to `poster` or `launch`.

## Gate findings

Verified by reading the code, not inferred:

1. `parse_registry` maps a type's `form` into `FORM`; `if_needs_form` skips the
   form stage when it is non-empty, and `build_author_brief` uses
   `FORM || FORCE`. A pinned form therefore reaches the plan and authoring turns
   without a graph edit.
2. `build_author_brief`'s `png` branch still carried `stillPlanLine` naming the
   launch card's lockup, headline, supporting line, chips, interface window and
   call to action. That would contradict the new form; the parts belong to the
   form vocabulary, not the brief.
3. The pi-render adapter's `parsePlan` rejects a form outside `PLAN_FORMS`, and
   `session-server` refuses a `plans` task whose form is not in that list. The
   adapter's `prompts/plan.md` and `prompts/plans.md` also state the generic
   ambient close carries a Source.
4. The graph duplicates the vocabulary into `normalize_input`'s `FORCES` and
   `notify_form_options`/`parse_form_submission`'s `VOCAB`. The curator export no
   longer carries a `FORMS` copy.
5. The plan/review prompts treat an ambient page's close as carrying a Source,
   and `visual_review_composition.md` prints a brief's `Source:` line on the
   close. Both would push the poster furniture back into an `og_image`.

## Decisions

### D1 — `og_image` is agent-authored, static, png, 1.91:1 at viewport 1200

The composer is the only author that can hold exact lettering and the brand
typeface. `aspect: "1.91:1"` with viewport 1200 yields 1200x628, the
1200x630-class frame the acceptance asks for. No `durationSeconds`,
`secondsPerScene`, `holdSeconds` or `introScene` (a still declares no clip).

### D2 — A new `og_image` form, pinned by the type

The form definition owns the card: one headline centred on the canvas and sized
to fill it, at most one supporting line, legible at 600 px wide, no Source, no
date, no footer, no chips. The registry sets `"form": "og_image"`. The studio
honours a type's form ahead of `FORCE`, so `poster` and `launch` cannot replace
it; the graph and adapter enums carry the name so `FORCE=og_image` and plan
validation accept it.

### D3 — The brief states no card parts

`stillPlanLine` becomes generic ("what it carries and how it fills the frame").
The launch card and link-preview definitions live in `visual_forms.md`; the
brief carries that file verbatim rather than restating one form's parts.

### D4 — `og_image` is exempt from the Source-close rules

The plan and review prompts state that an `og_image` carries no Source, date,
footer or chips, and that missing Source is not a finding for it; adding that
furniture is a finding. The adapter plan prompts say the same.

## Alternatives rejected

- **Reuse `poster` or `launch` as the form** — the rejected forms are what put
  the Source line, chips and half-empty frame on the card.
- **Add flags to `poster`/`launch`** — changes existing types and still leaves
  the shape undefined in the form vocabulary.
- **Gemini raster at 1.91:1** — no exact lettering or typeface, which is the
  whole point of a link-preview headline.
- **A new render branch** — the composer's still path already yields the final
  frame at the type's declared container.

## Risks

- **The adapter image must be rebuilt for a live run.** `PLAN_FORMS` is baked
  into the pi-render image. The publish workflow rebuilds and re-pins it after a
  source change on `main`; the n8n graph still needs the owner's apply.
- **The registry and vocabulary are read from `main`.** A run before the merge
  answers `unknown asset type: og_image`; the type is live only after the
  dataset and prompt are on `main`.
- **600 px legibility is a visual property.** The review prompt names it as a
  finding, but only a live render shows whether the composer honoured it.
- **The plan schema requires a close line.** An `og_image` has at most one
  supporting line; the plan can carry that line (or the headline) in `close.line`
  with an empty `source`, which `parsePlan` accepts.

## Open questions

- Whether the article writer (#149) requests `og_image` as an asset type is a
  decision for that lane, not this type addition.

## Definition of done

- `visual_types.json` declares `og_image` pinned to `form: og_image`, and
  `visual_forms.md` defines the form.
- Both graph copies and the adapter vocabulary carry `og_image`; the still brief
  no longer names launch-card parts.
- `openspec validate --all` passes and the pi-render tests pass.
- `[UNVERIFIED live]` A Visual Studio run with `ASSET_TYPES=og_image` renders a
  1200x630-class PNG at 600 px, with none of the poster furniture. Needs the
  merge to `main` (registry and forms), the adapter image rebuild/digest pin and
  the owner-approved graph apply.
