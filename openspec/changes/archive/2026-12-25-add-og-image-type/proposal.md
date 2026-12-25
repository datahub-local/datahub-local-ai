# Proposal

## Why

The owner's feedback on the two `launch_card` test runs (20354 and 20378) is that
the card must not carry a Source line, its text must be centred and fill the frame,
and date/footer furniture makes no sense for a link-preview image. `poster` is
defined as a headline plus up to three labels or figures and the Source, and
`launch` as a thing we ship; both put a Source/date line on the card and leave
half the frame empty. Feeds #149.

## What Changes

- Add the `og_image` form to `agents/n8n/prompts/visual_forms.md`: one headline
  centred on the canvas and sized to fill the frame, at most one supporting line,
  legible at 600 px wide, with no Source line, no date, no footer and no chips.
- Add the `og_image` type to `agents/n8n/datasets/visual_types.json`: authored by
  the composer agent, `static`, `png`, `1.91:1`, viewport 1200, and pinned to the
  `og_image` form.
- Add `og_image` to the three vocabulary copies in the Visual Studio graph
  (`normalize_input`'s `FORCES` and `notify_form_options`/`parse_form_submission`'s
  `VOCAB`) and to the pi-render adapter's `PLAN_FORMS` and plan/plans prompts.
- Make the still brief's plan line generic instead of naming launch-card parts,
  and state the `og_image` form's no-Source/no-furniture rule in the plan and
  review prompts so the critic does not ask for the poster furniture back.
- Update the Visual Studio section of `docs/agent/n8n.md`.

## Capabilities

### Modified Capabilities

- `visual-studio`: the type registry declares `og_image`; the form vocabulary
  declares it and the `FORCE` enum carries it; a type pinning `og_image` renders
  the link-preview card and cannot substitute `poster` or `launch`.

## Non-goals

- No change to the article writer or the blog's `og:image` generation (that is
  the rest of #149 and #150).
- No new render branch or raster author; this reuses the composer's still path.
- No change to `launch_card` or `poster`; they keep their Source/date furniture.
