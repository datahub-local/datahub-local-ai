# Tasks

## 1. Form and contract

- [x] 1.1 Update the `og_image` definition in `agents/n8n/prompts/visual_forms.md`:
      article title (not the take) as the only headline, centred and sized to fill the
      frame, at most one supporting line and one small line carrying the article
      URL or blog domain (alvsanand.com); at most 3 text blocks and 20 words in all;
      legible at 600 px at 1200x630; no Source, date, footer, chips or non-caller
      headline.
- [x] 1.2 Add `TITLE` and `URL` to both `visual_studio.workflow.json` copies'
      `main_trigger` workflow inputs and `form_trigger` fields.
- [x] 1.3 Read `TITLE` and `URL` in `normalize_input` and pass them through the
      request; carry them in `agent_result` for review turns.
- [x] 1.4 In `build_author_brief`, for `og_image` replace the take block with the
      article title and derived blog domain, refuse a missing `TITLE`/`URL` naming
      the field, and keep the generic still plan line; use a card-only brief with
      no article body, Source line, motion rules or other form vocabulary.

## 2. Prompts

- [x] 2.1 Update adapter `plan.md` and `plans.md` for the article-title card and
      URL/domain line.
- [x] 2.2 Update n8n `visual_review_plan.md`, `visual_review_plans.md` and
      `visual_review_composition.md` so the critic checks article title, URL/domain
      line, absence of take/Source/date/footer/chips and 600 px legibility.
- [x] 2.3 Update `docs/agent/n8n.md` with `TITLE`/`URL` and the article card rules.
- [x] 2.4 State in `visual_forms.md`, `visual_review_forms.md`, the plan/plans and
      composition review prompts and pi-render `plan.md`/`plans.md` that an `og_image`
      is the article's link-preview card only, never its lead, hero or main body
      picture; the article's own hero and figures carry its explanatory visuals and
      a card used as the article's main visual is rejected.

## 3. OpenSpec

- [x] 3.1 Land the `visual-studio` delta for the trigger contract and
      `An og_image is a link-preview card`; validate all specs.
- [x] 3.2 Add the `visual-studio` rejection scenario and the `content-writer`
      main-picture scenario: an `og_image` keeps `meta` placement only, never the
      article's lead, hero or main body picture.

## 4. Verification and live apply

- [x] 4.1 Run the pi-render tests and `openspec validate --all`.
- [x] 4.2 Check every edited Code node parses, the export is on the tidy layout,
      and a local stub run gives `og_image` the caller title/domain brief and fails
      without `TITLE`/`URL`.
- [ ] 4.3 Apply the changed Visual Studio nodes and trigger inputs live after the
      pull request merges and the owner authorizes it, then read back and validate the
      workflow. Do not apply before merge; Code nodes change.
- [ ] 4.4 `[UNVERIFIED live]` Run `ASSET_TYPES=og_image` with a title and URL and
      verify the 1200x630-class PNG carries the article title and domain line, no
      take/Source/date/chips, at most 3 text blocks / 20 words, and reads at 600 px.

## 5. Concise card and writer request

- [x] 5.1 Restrict the `og_image` brief in `build_author_brief` to title, derived
      domain, style, frame, brand and reviewer feedback; exclude `CONTENT`, `SOURCE`,
      motion rules and non-`og_image` form definitions.
- [x] 5.2 Enforce the 3 text blocks / 20 words, no Source/date/footer/chips and
      caller-title-only headline rules in `visual_forms.md`, the n8n review prompts
      and the pi-render `plan.md`/`plans.md`.
- [x] 5.3 Restore the Article Content Writer's `og_image` request with the draft
      title in `CONTENT` and `TITLE` (no article body) and the article URL in `URL`;
      the studio accepts it.
- [x] 5.4 Update `docs/agent/n8n.md` and the `visual-studio` spec delta; validate
      the export and all specs.
