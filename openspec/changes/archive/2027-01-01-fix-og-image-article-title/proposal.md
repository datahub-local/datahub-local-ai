# Proposal

## Why

The first live `og_image` run (20439) drew the post's take as the main text, and the
owner rejected it: an article's link-preview image must carry the article title as
the main text and the article URL or the blog's main domain (alvsanand.com) as a
small line, never the Source line or the take. The previous form said only "one
headline" and took no title or URL from the caller, so the composer had nothing
else to use. The first follow-up still sent the whole article as `CONTENT` to the
png brief with the motion rules and every form definition, so the card grew into a
poster; the form and critic now enforce a card-only brief and a hard copy budget,
and the article writer requests the card with `TITLE` and `URL`.

## What Changes

- Update the `og_image` form in `agents/n8n/prompts/visual_forms.md`: the caller's
  article title is the only headline (not the take), centred and sized to fill the
  frame, at most one supporting line, and one small line carrying the caller's
  article URL or blog domain (alvsanand.com); at most 3 text blocks and 20 words in
  all; legible at 600 px wide at 1200x630, with no Source, date, footer or chips.
- Add `TITLE` and `URL` to the Visual Studio trigger contract and `normalize_input`;
  `URL` may be the full article URL or the blog domain.
- `build_author_brief` gives `og_image` a concise brief carrying only the article
  title, the derived domain line, style, frame, brand and reviewer feedback, with no
  article body, Source line, motion rules or other form vocabulary, and refuses an
  `og_image` request missing either field by name; `agent_result` carries both across
  review turns.
- Update the plan/plans adapter prompts and the n8n plan/review prompts so the
  critic rejects more than 3 text blocks or 20 words, any Source, date, footer or
  chips, or a headline other than the caller's article title, and checks the 1200x630
  frame and 600 px legibility.
- Update the Article Content Writer's `execute_visual_studio` call and `og_image`
  plan slot so the writer requests `og_image` with the draft title in `CONTENT` and
  `TITLE` (no article body) and the article URL in `URL`.
- Update `docs/agent/n8n.md` with the new caller parameters and card rules.
- Apply the Visual Studio graph live after the owner approves, since Code nodes
  change.

## Capabilities

### Modified Capabilities

- `visual-studio`: the trigger contract takes `TITLE` and `URL`; an `og_image`
  renders the caller's article title as the only headline with a small URL/domain
  line, a card-only brief, at most 3 text blocks and 20 words, and no poster
  furniture; it is link-preview only and never the article's lead, hero or main
  body picture.

## Non-goals

- No change to `launch_card`, `poster`, or the registry's `og_image` frame.
- No change to the article writer's commit and site-override flow beyond the
  `og_image` request fields.
