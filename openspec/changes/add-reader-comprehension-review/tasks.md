# Tasks

`add-human-story-gate` task 5.2/5.3 replay the labelled runs; this change reuses its plan,
stills and ledger. `add-visual-form-plan-options` may land first: the reader's plan pass
then runs on the chosen plan, never on each option.

## 1. The scene contract

- [x] 1.1 `agents/n8n/prompts/visual_scene.md`: the meaning line is required on every
      content scene and title-positioned; a scene that shows a figure, a chart, a diagram,
      code or a structure states what it shows and the claim it supports; a number sits with
      its comparison where the content states one; labels are optional and never a substitute.
- [x] 1.2 Same file: the copy rule names the meaning line as the scene's title (not an added
      eyebrow or caption); content scenes stay one line of six words with up to three labels
      and one figure; the title and closing lines may run to twelve words because they carry
      no labels.
- [x] 1.3 Same file: the title is the subject plus the take, and the close is the outcome the
      take leads to plus the Source; neither is a sentence selected from the body, a topic
      label or a restatement of the other.
- [x] 1.4 `agents/n8n/prompts/visual_review_composition.md`: add the meaning-line check and
      the title/close-vs-take check to the story section, before geometry; a recall that
      cannot state a scene's meaning is a finding.
- [x] 1.5 `agents/n8n/prompts/visual_review_plan.md`: judge `take`, the title line and the
      close against the post before the plan is approved; a title that names the subject only
      or a close that repeats it is a finding.

## 2. The take reaches the studio

- [x] 2.1 `agents/adapters/pi-writer/prompts/linkedin_post.md`: answer `<take>` after
      `</output>`, beside `<hook>` and `<form>`; one line, at most twelve words, the post's
      claim, not its topic and not a question.
- [x] 2.2 `agents/adapters/pi-writer/session-lib.mjs`: `parsePostTake` (trim, collapse
      whitespace, return the word count; a missing tag is empty and an over-long line is the
      review's failure) and `post.take` on the answer; `session-server.mjs` returns it.
- [x] 2.3 `agents/adapters/pi-writer/prompts/linkedin_post_review.md`: a take that names the
      topic, restates the opening or exceeds twelve words is a failure; a missing take is not
      (the studio derives one).
- [x] 2.4 `agents/adapters/pi-writer/test/post.test.mjs`: the take tag, the whitespace
      normalisation, the missing tag and the over-long answer.
- [x] 2.5 `agents/n8n/workflows/linked_in_post_creator.workflow.json`: write `TAKE` from the
      accepted answer when the row was empty at run start, after the text approval; a rejected
      attempt writes nothing.
- [x] 2.6 `agents/n8n/workflows/linked_in_post_sharing.workflow.json`: pass `TAKE`,
      `AUDIENCE` and `READER_ROLE` to the studio request; the row's values, never a default
      invented in the graph.
- [x] 2.7 New `agents/adapters/pi-writer/prompts/linkedin_post_reader_recall.md`: the blind
      recall for a post — the post text and the profile only, no URL, article, topic,
      description, hook, variety directives or feedback; answer what it is about, what it now
      believes, what it would repeat, what it skipped and what it expected.
- [x] 2.8 `agents/adapters/pi-writer/prompts/linkedin_post_review.md`: carry the recall as a
      section; fail when the recall cannot state the post's claim, or states a claim the take
      does not; a blank take is judged against the post's own opening claim.
- [x] 2.9 `agents/adapters/pi-writer/session-server.mjs`: the review task takes the recall
      and the review, both in a fresh session on the reviewer seat; the review receives the
      resolved variety directives, hook and rules as data, not from the drafting transcript;
      return `post.reader` (recall and findings).
- [x] 2.10 `agents/adapters/pi-writer/test/`: the blind recall request, that both turns name a
      fresh session and the reviewer seat, the directives arriving as data, the recall
      reaching the review, and a reader failure surfacing as a review failure.
- [x] 2.11 `agents/n8n/workflows/linked_in_post_creator.workflow.json`: a reader failure fails
      the review and its finding rides the review explanation the creator already carries to
      the retry; the attempt bound is unchanged.

## 3. The studio contract and the plan

- [x] 3.1 `agents/n8n/workflows/visual_studio.workflow.json` `normalize_input`: accept
      `TAKE`, `AUDIENCE` and `ROLE`; validate the level against the committed definitions and
      fail by name; blank level reads `MEDIUM`, blank role is empty.
- [x] 3.2 `build_author_brief`: put the take in the preamble before the content, and the
      reader profile with the scene rules; when the take is blank, say that the plan must
      state one.
- [x] 3.3 `agents/n8n/prompts/` plan contract (`build_author_brief` / `execute_plan`): the
      plan carries `take`; the title line is `subject` plus `take`.
- [x] 3.4 Plan gate: run the reader recall on the plan's on-screen lines and the reader
      comparison on that recall, in the same round as the plan critic; one revision carries
      both verdicts.

## 4. The reader on the render

- [x] 4.1 New `agents/n8n/prompts/visual_review_reader_recall.md`: the blind turn. The
      artifact only — the stills are supplied as images; the on-screen lines are supplied as
      text for a plan. Answer `about`, `belief`, `repeat`, `skipped`, `expected` and the
      per-still `read`. No brief, no post, no plan intent, no person's feedback.
- [x] 4.2 New `agents/n8n/prompts/visual_review_reader_compare.md`: the text-only turn over
      the recall, the take, the profile and the person's requirements. Answer `matched`,
      `missed`, `weak`, `uninteresting`, `unsaid` and findings in the review protocol with
      `quote` and `fix`; a finding must keep the content's claims.
- [x] 4.3 `agents/n8n/workflows/visual_studio.workflow.json`: `build_reader_recall`,
      `reader_recall`, `parse_reader_recall`, `build_reader_compare`, `reader_compare`; both
      are stateless calls with no session, the recall receives only stills, the comparison
      receives the text.
- [x] 4.4 `parse_reader_verdict`: the reader's own ledger (`READER_FINDINGS`, `READER_ROUND`,
      `READER_RECALL`, `READER_COMPARE`), its own bound (`READER_CYCLES`, default 3, 1–5), the
      stalled rule and the unreadable-is-not-a-pass rule.
- [x] 4.5 Correction: `review_feedback` carries the union of the craft and reader open
      findings, ordered by severity, and increments only the ledgers that have a fresh
      finding; one render per round.
- [x] 4.6 `agent_result` / the asset record: `READER_PROFILE`, `READER_RECALL`,
      `READER_COMPARE`, `READER_FINDINGS`, `READER_CYCLES_USED`; `NEEDS_REVIEW` when either
      loop ends with an open finding.
- [x] 4.7 Slack approval: print the profile, the recall and "what the writer meant / what the
      reader understood" beside the asset, and name an unfinished reader loop.

## 5. The writer's reader aspect

- [x] 5.1 `agents/adapters/pi-writer/prompts/article_aspect_reader.md`: the blind recall and
      the comparison for a draft; the recall gets the title and body only, the comparison gets
      the entry's brief and the recall.
- [x] 5.2 `agents/adapters/pi-writer/prompts/article_aspects.json`: add the `reader` entry
      with its prompt and focus; the registry stays the single list.
- [x] 5.3 `agents/adapters/pi-writer/session-server.mjs`: the reader aspect is taken in two
      turns in the same aspect pass, in a fresh session on the reviewer seat; the recall omits
      the brief, the comparison receives it, and the improvement turn stays in the draft's
      session.
- [x] 5.4 `agents/adapters/pi-writer/session-lib.mjs`: the comparison answers in the aspect's
      `<findings>` protocol through `parseFindings`; an unreadable answer contributes no
      findings and leaves the other aspects running.
- [x] 5.5 `agents/adapters/pi-writer/test/`: the two-turn ordering, the fresh-session
      isolation, the reviewer seat, the blind brief, the parse and the failure path; no test
      asserts a prompt's text.
- [x] 5.6 `agents/n8n/workflows/article_creator.workflow.json`: the improvement turn applies
      the reader's findings and the aspect re-runs, bounded at three; the automatic one-turn
      lane in `article_content_writer.workflow.json` is unchanged.
      Not done: `article_creator` is a task dispatcher — `aspects` and `improve` are separate
      runs, so the bound belongs to a caller loop, not a graph edge. The automatic lane is
      unchanged; the on-demand lane applies the findings in its improve turn.

## 6. Audience

- [x] 6.1 `agents/adapters/pi-writer/prompts/article_audiences.md`: add the roles section;
      a role is an angle on a level, never a replacement for it.
- [x] 6.2 `content_queue`: add `AUDIENCE` (blank `MEDIUM`) and `READER_ROLE` (optional); the
      intake and the row's validation accept them; an unknown level is refused by name.
- [x] 6.5 `article_queue`: add `READER_ROLE` (optional; `AUDIENCE` already exists) and pass it
      to the aspect brief. The article's figures and hero do not use the reader; the raster
      review remains their review. `TAKE` is a post-lane column and is not added here.
- [x] 6.3 Studio: fetch the definitions file through `DownloadTemplate` with
      `repo_path: agents/adapters/pi-writer/prompts`; no copy under `agents/n8n/prompts/`.
- [x] 6.4 `docs/agent/n8n.md`: the new review order, the take, the two bounds and the reader
      profile.

## 7. Verify

- [x] 7.1 `openspec validate add-reader-comprehension-review --strict`.
- [x] 7.2 `node --test 'agents/adapters/pi-writer/test/*.test.mjs'`; `node --check` on the
      changed adapter modules.
- [x] 7.3 `python3 agents/n8n/scripts/tidy_workflow.py agents/n8n/workflows/visual_studio.workflow.json
      agents/n8n/workflows/linked_in_post_creator.workflow.json
      agents/n8n/workflows/linked_in_post_sharing.workflow.json` and the `--changes` spec for
      the applied edits.
- [ ] 7.4 Replay the labelled runs: 17579 (missing conclusion), 17587 (fade-out and cut
      lines) and the four diagram runs; name the comprehension finding each now produces.
- [ ] 7.5 One live `animation_linkedin_video` run on the Genie row: the take is the title, the
      recall matches it, the close carries its outcome and the Source, and the approval shows
      the recall. A run whose reader loop ends open is reported with its findings named.
- [ ] 7.6 Confirm the writer pod carries `MODEL_MAIN_NAME` and `MODEL_REVIEWER_NAME`; the split
      shipped 2026-11-29, and a reader turn that names the main seat is a silent failure.
