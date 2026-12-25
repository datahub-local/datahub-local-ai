# Tasks

## 1. Form and registry

- [x] 1.1 Add the `og_image` definition to `agents/n8n/prompts/visual_forms.md`:
      one headline centred on the canvas and sized to fill the frame, at most one
      supporting line, legible at 600 px wide, no Source line, no date, no footer
      strip, no chips. One line in the file's existing shape, ASCII only, no form
      name inside the definition.
- [x] 1.2 Add `og_image` to `agents/n8n/datasets/visual_types.json`:
      `brandKind: diagrammatic`, `author: agent`, `render: static`, `format: png`,
      `aspect: 1.91:1`, `form: og_image`, `available: true`, budget
      `fps: 30 / frames: 30 / viewport: 1200`; no `durationSeconds`,
      `secondsPerScene`, `holdSeconds` or `introScene`.

## 2. Graph enums and still brief

- [x] 2.1 Add `'og_image'` to `normalize_input`'s `FORCES` in both copies of
      `agents/n8n/workflows/visual_studio.workflow.json`.
- [x] 2.2 Add `'og_image'` to `notify_form_options`'s and
      `parse_form_submission`'s `VOCAB` in both graph copies.
- [x] 2.3 Replace the launch-card-specific `stillPlanLine` in
      `build_author_brief` with a generic card plan line, so the form vocabulary
      owns the parts; both graph copies.
- [x] 2.4 Check every edited `jsCode` parses under `node --check` wrapped in an
      async function, and the export remains on `tidy_workflow.py`'s layout.

## 3. Adapter vocabulary

- [x] 3.1 Add `"og_image"` to `PLAN_FORMS` in
      `agents/adapters/pi-render/session-lib.mjs`; soften the ambient plan
      instruction's Source clause to "when the form carries one".
- [x] 3.2 State the `og_image` no-Source/no-furniture rule in
      `agents/adapters/pi-render/prompts/plan.md` and `plans.md`, and add
      `og_image` to the plan method's form list.

## 4. Review prompts

- [x] 4.1 Add `og_image` rules to `visual_review_plan.md` and
      `visual_review_plans.md`: a link-preview card, not `poster` or `launch`;
      furniture or half-empty frame is a finding; missing Source is not.
- [x] 4.2 Add `og_image` rules to `visual_review_composition.md` and
      `visual_review_forms.md`: no Source line, no date, no footer, no chips,
      centred headline, legible at 600 px; an `og_image` is not a moving-visual
      candidate.

## 5. Documentation and OpenSpec

- [x] 5.1 Update the Visual Studio section of `docs/agent/n8n.md`: type count and
      `og_image` entry, `FORCE` list, the form-pin and adapter/image note.
- [x] 5.2 Land the OpenSpec change and its `visual-studio` delta.

## 6. Verification

- [x] 6.1 Run the pi-render adapter tests.
- [x] 6.2 Run `openspec validate --all`.
- [x] 6.3 Execute the updated registry/brief path locally with a stub `$` to
      confirm `og_image` resolves to form `og_image`, ambient mode, 1200x628 and a
      still brief that carries the definition and no launch-card parts.
- [ ] 6.4 `[UNVERIFIED live]` Run Visual Studio with `ASSET_TYPES=og_image` and
      check the rendered PNG is 1200x630-class, reads at 600 px and carries no
      Source, date, footer or chips. Blocked on merge to `main` (registry and
      vocabulary), the adapter image rebuild/digest pin, and the owner-approved
      graph apply.
