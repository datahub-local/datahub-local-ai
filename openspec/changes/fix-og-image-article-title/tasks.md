# Tasks

## 1. Form and contract

- [x] 1.1 Update the `og_image` definition in `agents/n8n/prompts/visual_forms.md`:
      article title (not the take) as the main text, centred and sized to fill the
      frame, at most one supporting line and one small line carrying the article
      URL or blog domain (alvsanand.com); legible at 600 px, no Source, date, footer
      or chips.
- [x] 1.2 Add `TITLE` and `URL` to both `visual_studio.workflow.json` copies'
      `main_trigger` workflow inputs and `form_trigger` fields.
- [x] 1.3 Read `TITLE` and `URL` in `normalize_input` and pass them through the
      request; carry them in `agent_result` for review turns.
- [x] 1.4 In `build_author_brief`, for `og_image` replace the take block with the
      article title and derived blog domain, refuse a missing `TITLE`/`URL` naming
      the field, and keep the generic still plan line.

## 2. Prompts

- [x] 2.1 Update adapter `plan.md` and `plans.md` for the article-title card and
      URL/domain line.
- [x] 2.2 Update n8n `visual_review_plan.md`, `visual_review_plans.md` and
      `visual_review_composition.md` so the critic checks article title, URL/domain
      line, absence of take/Source/date/footer/chips and 600 px legibility.
- [x] 2.3 Update `docs/agent/n8n.md` with `TITLE`/`URL` and the article card rules.

## 3. OpenSpec

- [x] 3.1 Land the `visual-studio` delta for the trigger contract and
      `An og_image is a link-preview card`; validate all specs.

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
      take/Source/date/chips, and reads at 600 px.
