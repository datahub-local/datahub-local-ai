# Proposal

## Why

The first live `og_image` run (20439) drew the post's take as the main text, and the
owner rejected it: an article's link-preview image must carry the article title as
the main text and the article URL or the blog's main domain (alvsanand.com) as a
small line, never the Source line or the take. The previous form said only "one
headline" and took no title or URL from the caller, so the composer had nothing
else to use.

## What Changes

- Update the `og_image` form in `agents/n8n/prompts/visual_forms.md`: the caller's
  article title is the main text (not the take), centred and sized to fill the
  frame, at most one supporting line, and one small line carrying the caller's
  article URL or blog domain (alvsanand.com), with no Source, date, footer or chips.
- Add `TITLE` and `URL` to the Visual Studio trigger contract and `normalize_input`;
  `URL` may be the full article URL or the blog domain.
- `build_author_brief` passes the caller's article title and derived blog domain to
  the composer for `og_image` instead of the take block, and refuses an `og_image`
  request missing either field by name; `agent_result` carries both across review
  turns.
- Update the plan/plans adapter prompts and the n8n plan/review prompts so the
  critic checks the article title, the URL/domain line, and the absence of the
  take, Source line, date, footer or chips.
- Update `docs/agent/n8n.md` with the new caller parameters and card rules.
- Apply the Visual Studio graph live after the owner approves, since Code nodes
  change.

## Capabilities

### Modified Capabilities

- `visual-studio`: the trigger contract takes `TITLE` and `URL`; an `og_image`
  renders the caller's article title as the main text with a small URL/domain line
  and no poster furniture.

## Non-goals

- No change to the article writer workflow (#149); that lane passes `TITLE` and
  `URL` when it requests `og_image`.
- No change to `launch_card`, `poster`, or the registry's `og_image` frame.
