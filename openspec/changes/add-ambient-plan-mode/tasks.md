# Tasks

## 1. The adapter

- [x] 1.1 `session-lib.mjs`: `PLAN_MODES = ["sequence", "ambient"]`; `parsePlan(answer, { mode = "sequence" })`
      selects the scene field set (`transition` only in sequence), tolerates `beat` as `part`, stamps
      `plan.mode`, and leaves the default path byte-identical.
- [x] 1.2 `planInstruction({ format, isIteration, mode })` and `planOptionsInstruction({ format, form, mode })`
      name the mode; the sequence sentences stay, an ambient sentence replaces them.
- [x] 1.3 `parsePlanOptions(answer, { form, mode })` passes the mode through.
- [x] 1.4 `session-server.mjs`: read `request.mode`, reject a value outside `PLAN_MODES` with a reason,
      pass it to the instruction, the parser and the options parser.
- [x] 1.5 `prompts/plan.md` and `prompts/plans.md`: keep the sequence object as the default; add the
      ambient object and the derivation paragraph; scope "three to five content scenes" to `sequence`.
- [x] 1.6 `prompts/forms.md`: say the form settles composition and the plan mode settles motion;
      `poster`/`diagram` may animate in place.
- [x] 1.7 Tests: ambient parse (parts, no transition, `beat` tolerated, mode stamped); sequence
      unchanged; instruction and option-instruction carry the mode; `parsePlan` without a mode is
      `sequence`.

## 2. The prompts the model reads

- [x] 2.1 `visual_forms.md`: one grouping line — `story` is the only sequence, every other form is one
      frame animated in place.
- [x] 2.2 `visual_scene.md`: a short "One frame" section — `scene` reads as `part`; no intro scene, no
      close slide, no progress line; fix the progress-line rule so an animated SVG is not a video.
- [x] 2.3 `visual_review_plan.md`, `visual_review_plans.md`: the scene-count and transition judgements
      apply to `mode: sequence`; an ambient plan is judged on whether one page carries the argument.
- [x] 2.4 `visual_review_composition.md`: parts not scenes for ambient; no progress line on an SVG;
      the close is the page's last line.

## 3. The workflow

- [x] 3.1 `build_author_brief` computes `PLAN_MODE` from `format`, `SCENES`, `INTRO_SCENE` and `FORM`.
- [x] 3.2 `build_plans_brief` and `build_plan_brief` derive the same mode again and carry it in the
      request body. Both graph copies.
- [x] 3.3 `node --check` each edited `jsCode`; `tidy_workflow.py` reports no moved node.

## 4. Gates

- [x] 4.1 `node --test 'agents/adapters/pi-render/test/*.test.mjs'` passes.
- [x] 4.2 `openspec validate add-ambient-plan-mode` and `openspec validate --all` pass.
- [ ] 4.3 Manual render: `svg_wide` and `figure` → one page, no progress line demanded;
      `animation_linkedin_video` → sequence unchanged. The live plan probe passed (200, `mode: ambient`,
      six parts, no `transition`); the render is still to run.

## 5. Apply and archive

- [x] 5.1 Rebuild the `pi-render` image and pin it. Landed 2026-12-09: publish run 48391010788, digest
      `sha256:e1986094…`, ArgoCD synced and the pod rolled. `pi-writer` was rebuilt by the same run.
- [x] 5.2 Apply `Visual Studio` with `--changes`. Landed: the three plan-body nodes match the export and
      the read-back reports `nothing to change`.
- [ ] 5.3 Archive once the image is live and 4.1–4.3 have run.

## 6. The page's grammar

- [x] 6.1 `visual_forms.md` (blog figure, no deck chrome, 25-word diagram), `visual_scene.md` (settle
      in two seconds, idle motion off text, no chrome, page copy budget), `plan.md` (parts are places,
      not steps; show what prose cannot), `authoring.md` (type size, settle, no text motion),
      `visual_motion_rules.md` (scope "nothing stops" and the camera move to the field on a page).
- [x] 6.2 The three critics: `visual_review_composition.md`, `visual_review_plan.md`,
      `visual_review_plans.md` reject late parts, illegible type, deck chrome, restated copy.
- [x] 6.3 `visual_studio.workflow.json` SVG branch settles the page in ambient mode (no sequence
      language); `article_content_writer.workflow.json` `build_commit_files` alt text stops naming the
      asset. Both graph copies.
- [x] 6.4 `node --test` passes; every edited `jsCode` passes `node --check`; `tidy_workflow.py` clean;
      `openspec validate --all` passes.
- [x] 6.6 The spec follows the code: mode is plan shape, not medium (a still type composes complete);
      the numeric legibility bound; `content-writer` alt and placement delta; the `FORCE` enum gains
      `launch` and `sketch`; the vocabulary names each form's temporal shape; the reader-recall pass
      reads parts, not scenes.
- [x] 6.7 A one-page form is one scene whose own content moves: the form brief, the form card and
      the form critic require motion for the whole length; the plan mode follows the chosen form;
      the card labels each option `3-5 scenes` or `one scene, animated in place`. `forms.md`,
      `visual_forms.md`, `visual_review_forms.md` state it.
- [ ] 6.8 Retry execution 19211's asset and confirm the one-scene option animates its own content
      (a flow, a graph or a mechanism) and carries no paragraph copy.
- [ ] 6.5 Re-check one named blog row end-to-end after the image and graph are live: the hero settles
      inside two seconds with no chrome, its labels survive at column width, and the alt carries the
      article title.

