# Tasks

## 1. The adapter's deterministic gate

- [x] 1.1 `session-lib.mjs`: `parseCheckReport(stdout)` runs over the `hyperframes check --json`
      envelope and returns `{ran, ok, reason, counts, findings}` capped at 25 (errors, warnings,
      info). A non-zero exit with a parsable report is `ran: true`; an unreadable body is
      `ran: false` with the reason. `checkArgs(dir)` owns the invocation so the flag list is
      testable.
      **Landed.** Verified against two real 0.9.1 envelopes from the deployed pod (`lips-j5n6da`
      0/4/1, `lips-60` 11/23/3); the real `bbox` object and `dataAttributes` shape are covered by
      the trimmed fixture. `--no-cache` and `--budget` were removed after the live binary rejected
      them with `Unknown flag: --cache`; the args are now
      `check <dir> --json --at-transitions --timeout=45000`.

- [x] 1.2 `session-lib.mjs`: `parseMotionSignals(stderr, durationSeconds)` parses freeze/black
      spans and `scdet` cuts; `MOTION_FILTER` is the exact ffmpeg filter.
      **Landed.** `freeze_start/end`, `black_start/end` and `lavfi.scd.time` were confirmed against
      ffmpeg 59 in the pod. `pix_th=0.02:pic_th=0.99` replaces the 10% default: `lips-60` reported
      seven false "black" spans at 10% (its dark background) and none at 2%, while a synthetic
      true-black second is still detected. Covered by tests for spans, plain keys, an
      unterminated span, sub-0.2 s cuts and empty stderr.

- [x] 1.3 `session-lib.mjs`: `stillTimesFor(signals, duration, {max, fps})` — one midpoint per
      detected scene, frames straddling each cut when room, settled frame appended by
      `stillArgs`, uniform grid fallback when no cut.
      **Landed.** The live 17510 render has **no hard cut** (`select=gt(scene,0.3)` selects zero
      frames), so the fallback is `min(max(ceil(duration/2.5), 8), cap)` uniform times — 12 across
      30 s instead of 8. Tests cover 7 scenes, no cuts at 12/30/60 s and a 20-scene cap.

- [x] 1.4 `session-server.mjs`: after the render and conformance, run the gate, the signals and
      the connector check, and add `check`, `signals`, `connectors` to the JSON response. A
      png/svg reports `ran: false` with the medium reason; a deck with only `out.html` reports that
      the engine cannot check its page.
      **Landed.** Server tests assert the fields and both not-checked reasons. One skip remains in
      the suite: the png still test needs `ffmpeg`, absent on this dev box.

## 2. Connectors as data

- [x] ~~2.1 `runtime/connectors.js`~~ **removed, §9**: `HFConnectors.draw(list, opts)` resolves ids, measures the live
      boxes, draws one overlay with `data-connector` / `data-connector-head`, and sets
      `data-hf-connectors` to `ok` or `error:<ids>`.
      **Landed.** Verified in the pod's Chromium: the resolved pair produced both tags, the
      missing target produced `data-hf-connectors="error:y"`. The stroke defaults to the
      composition's computed colour because the overlay sits outside it.

- [x] ~~2.2 Stage `connectors.js` beside `gsap.min.js`.~~ **removed, §9**
      **Landed.** `VENDOR_ASSETS` lists both; the Dockerfile copies both at the two places it
      staged gsap. A composer edit to the helper is overwritten each turn by design.

- [x] ~~2.3 `validateConnectors` reads `connectors.json`~~ **removed, §9**, dumps the settled DOM and parses the
      status attribute and the drawn tags.
      **Landed.** The real helper produced `ok` / `error:y` in the pod; absent file →
      `{declared: 0, drawn: 0, errors: []}`.

- [x] ~~2.4 `prompts/authoring.md`: the connector contract~~ **removed, §9** — declare in `connectors.json`, draw with
      `HFConnectors.draw` after both endpoints exist, never hand-place a line or head.
      **Landed.** Read back; no test over the prompt (repository rule).

## 3. The review ledger

- [x] 3.1 `agent_result`: the asset carries `SCENES`, `CHECK`, `CHECK_OK`, `CHECK_REASON`,
      `SIGNALS`, `CONNECTORS`, `MOTION_GATE`, `FORM`, `OPEN_FINDINGS` (inherited, not reset),
      `STALLED`, `VERDICT`, `NEEDS_REVIEW`; an error asset is `unread`.
      **Landed.** Both graph copies identical; `node --check` passes.

- [x] 3.2 `prepare_stills` / `encode_stills`: carry the ledger and append the open ids to the
      critic's text.
      **Landed.** The block is omitted when empty; stills follow it.

- [x] 3.3 `parse_verdict`: the ledger algorithm — ids, severity, `resolved`, `seen`, `stalled`,
      `RETRY = seen === 1`, unread is not a pass, check/craft warnings become findings, check
      findings are re-derived rather than inherited.
      **Landed.** Fixtures cover new/re-reported/resolved/silent, `unread`, no-verdict answers,
      case-insensitive ids, a fixed check error leaving the ledger, a stalled check error,
      craft copy findings (`line_unread`, `text_below_floor`, `dead_stretch`,
      `first_frame_empty`) and `film_silent` ignored.

- [x] 3.4 `parse_raster_verdict`: the same id/severity/resolution protocol; a raster with no image
      is `unread`.
      **Landed.** Both graph copies; no CHECK source, as the raster has no engine gate.

- [x] 3.5 `review_feedback` / `raster_feedback`: findings sorted by `(severity, id)` plus the
      no-regression line.
      **Landed.**

- [x] 3.6 `set_result`: run-level `NEEDS_REVIEW` and the per-asset fields.
      **Landed.**

## 4. The prompts

- [x] 4.1 `visual_review_composition.md`: rubric kept; ledger protocol, severity 1-3, `where`
      cites the still index, `unread` answer, no-fix-not-a-finding.
      **Landed.** No test over the prompt (repository rule); the eval set is the intended gate.

- [x] 4.2 `visual_review_raster.md`: the same protocol in one paragraph, keeping the
      prompt-change rule.
      **Landed.**

## 5. The approval

- [x] 5.1 `check_animation_result`: exposes `VERDICT`, `NEEDS_REVIEW`, `OPEN_COUNT`,
      `OPEN_FINDINGS`, `STALLED`, `CHECK_OK`, `CHECK_REASON`.
      **Landed.** The 17510 asset shape yields `NEEDS_REVIEW: true` and the open count.

- [x] 5.2 `notification_accept_animation`: three branches — findings with ids, unread with zero
      open, clean.
      **Landed.** Rendered for all three shapes; both copies identical.

## 6. Measure the critic

- [x] 6.1 `agents/adapters/pi-render/test/fixtures/review/` with the labelled incident renders.
      **Landed, first four cases.** `lips60-copy` (17296), `connector-head` (17523),
      `sketch-clean` (16955) and `sketch-svg-clean` (16965), each with its verbatim brief, the
      stills the critic received, and a 1 fps contact sheet where the medium has a timeline.
      The two sketch cases passed the old critic and are defective by eye (a near-empty frame;
      a gold arrow in empty space), so they are labelled from the frames, not the old verdict.
      Still to add: blank first frame (13770), wrong container (13785), the 7-scene miss,
      the panel overlap, and a human-verified clean negative (none exists yet).

- [x] 6.2 `scripts/score_review.mjs`: run a critic model over the fixtures, report TPR/TNR and the
      unparsed rate.
      **Landed, and run.** The script reads `cases.json` + stills (+ an optional 1 fps sheet),
      calls the gateway through `REVIEW_BASE_URL`/`REVIEW_API_KEY`/`REVIEW_MODEL`, normalises
      punctuation before keyword matching, and supports `--samples`. First baseline: TPR 4/4,
      finding recall 8/8 across 2 samples, unparsed 0%, TNR `n/a` (no clean negative yet).

- [x] 6.3 Record the first baseline and the model/rubric versions in `design.md`.
      **Landed.** The appendix records the model, the prompt, the per-case 2/2 results and the
      pre-sheet instability; TNR is `n/a` until a human-verified clean render exists.

## 7. Verify and record

- [x] 7.1 Adapter suite: `node --test test/` → 82 tests, 81 pass, 0 fail, 1 skipped (the png test
      needs `ffmpeg`, absent on the dev box).
      **Landed.** The workflows have no committed test (owner rule).

- [x] 7.2 Every changed jsCode passes `node --check` inside an `(async () => { … })()` wrapper;
      both graph copies are byte-identical per node.
      **Landed.**

- [x] 7.3 `openspec validate close-visual-review-holes --strict` → valid.
      **Landed.**

- [ ] 7.4 Apply to the live instance and run one `animation_linkedin_video` request; confirm the
      asset carries `CHECK`, `OPEN_FINDINGS`, `NEEDS_REVIEW` and the approval names any finding.
      **Not landed.** No deploy was made. The order is fixed by the image being multi-arch and
      published by CI: (1) commit and push to `main`, which runs `Test Agents` then
      `publish-images.yaml` and pins the new digest in `agents/sympozium/values/*.gotmpl`;
      (2) roll the Sympozium session so the pod carries `runtime/connectors.js` and the new
      parsers; (3) apply both workflow exports with `scripts/apply_workflow_changes.py`, then
      re-activate and re-read `activeVersion`; (4) run one `animation_linkedin_video` request.
      The local image was built and inspected (the runtime split is present), but it is amd64-only
      and the agent nodes are arm64, so a local push is not a deploy. Applying the workflows before
      the image would correctly mark every mp4 `Xcheck-absent` and block approvals.

- [x] 7.5 Update the Visual Studio section of `docs/agent/n8n.md`.
      **Landed.** The review subsection, the 17510 evidence, the check flags, the copy gate, the
      black threshold, the connector contract, the ledger and the approval are documented.

## 8. What 18531 left open

Execution 18531 is a six-scene, 24 s `svg_wide` diagram returned as `out.svg` and reviewed
normally. Its stills showed 6/12/18/24 s, so two scenes were never seen; its arrows converged
four heads on one point and one dashed head landed in the gap between two boxes; and its own
`data-connectors` attribute declared arrows that nothing draws. Each has one cause.

- [x] 8.1 `session-lib.mjs` / `session-server.mjs`: an SVG's stills are its own scene times.
      `svgSampleTimes(svgText, duration)` reads the `begin` values of the file's SMIL animations,
      takes one midpoint per scene and appends the settled frame; `makeStills` reads `out.svg`
      and passes them as the virtual-time budgets. A file with no timeline falls back to a
      uniform grid (`ceil(duration/2.5)`, 8 to 10), never the four quarters.
      **Landed.** Tests cover the 18531 timeline (eight stills, 1.6 s → 24 s), a static file and
      no duration.

- [x] 8.2 `runtime/connectors.js` / `session-lib.mjs`: shared anchors take slots. `slotPools`
      numbers the declarations that share a `from` and a `to`, and `slotFraction` gives each its
      own point on the edge (1/(n+1) … n/(n+1), clamped to 0.15–0.85) instead of the midpoint;
      a lone connector is unchanged, so nothing that already looked right moved.
      **Landed.** Both copies identical; tests assert three landing points on one target edge and
      three distinct head tips from the browser helper.

- [x] 8.3 `parse_verdict`: `Xconnectors-none` is a finding only in a medium with a DOM.
      An SVG or a still has no `connectors.json` channel, so the old check demanded a correction
      the composer could not make; 18531 answered it with hand-placed geometry plus a
      `data-connectors` label.
      **Landed.** The requirement now covers `mp4|gif|webp|html`; `node --check` passes and both
      graph copies are byte-identical.

- [x] 8.4 Prompts: the critic names a fan that converges on one point as a knot; the motion
      grammar requires distinct landing points and a head on the axis its line ends; the
      authoring guide states that a standalone SVG runs no `connectors.js` and carries no
      `data-connectors`.
      **Landed.** No test over prompt text (repository rule); the eval corpus is the intended
      gate.

- [ ] 8.5 Add 18531's scene stills to `test/fixtures/review/` as a case the critic must fail on
      the converged heads, and re-run `score_review.mjs` against it.
      **Not landed.** The frames exist (four scenes rasterised from the artifact) but the
      corpus takes the stills the critic actually received, and those were the four quarters;
      adding the scene-correct set would measure the new sampler rather than the critic.

## 9. Correction: the drawer is the model

- [x] 9.1 Remove the connector helper and its gate. `runtime/connectors.js`,
      `connectorGeometry`, `connectorsVerification`, `readConnectorDeclarations`,
      `validateConnectors`, the `connectors` response field, the `connectors.json` contract and
      the `Xconnectors-*` derived findings are gone; the staged GSAP is the only vendor asset.
      **Owner direction, 2026-12-01.** A function that computes arrow geometry is a visual
      decision in code: it is ours to maintain, it cannot see the composition, and it cannot run
      where the composition is a standalone SVG — 18531 satisfied its declaration check with
      hand-placed geometry and a `data-connectors` label that nothing drew. An arrow is the
      composer's element, and the critic's arrow item judges it: a head in empty space, a shaft
      and a head on different axes, four heads on one point are visible in a still.
- [x] 9.2 Keep the two things that are not visual decisions: the critic's arrow rules (a model
      judging a still) and the scene sampler (which frames the critic is shown).
      **Landed.** This is the line §2 crossed; it is now the rule for the lane.
