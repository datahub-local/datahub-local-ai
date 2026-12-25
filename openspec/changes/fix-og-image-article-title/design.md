# Design

## Context

The `og_image` form was added in `archive/2026-12-25-add-og-image-type` as a
headline card, but a run with a LinkedIn post (`CONTENT` ending in `Source: host`)
produced the post's take as the headline. An article link-preview image is the
article's own title plus its link, not a claim card. The caller (article writer,
#149) knows both values, so the studio must accept them rather than infer them
from the content or the take.

## Gate findings

Verified by reading the code, not inferred:

1. `visual_types.json` already declares `og_image` as an agent static png at 1.91:1
   with `form: og_image`; the frame and type pin need no change.
2. `normalize_input` reads trigger fields and returns the normalized request; it did
   not read `TITLE` or `URL`.
3. `build_author_brief` always prepends `takeBlock` to the brief and had no
   og_image-specific data block; the phone-brief png branch is shared with
   `launch_card`.
4. `agent_result` rebuilds the asset field by field across review turns, so a new
   request field must be named there or correction turns lose it.
5. The adapter's `PLAN_FORMS` already accepts `og_image`; `prompts/plan.md` and
   `prompts/plans.md` still described the old headline-only card, and the n8n
   review prompts still compared an `og_image` to a headline rather than the
   article title.

## Decisions

### D1 — Caller parameters are `TITLE` and `URL`

Both are optional on the general contract and required when `og_image` is
requested. `TITLE` is the article title; `URL` is the article URL or the blog
domain. The brief derives the domain from `URL` (`https://alvsanand.com/blog/...`
and `www.alvsanand.com` both become `alvsanand.com`), so the small line is short
and never the Source host. A missing field fails the run naming `TITLE` or `URL`.

### D2 — The og_image brief replaces the take block

For `og_image`, `build_author_brief` prepends the article title as the main text
and the derived domain as the one small line, instead of the take block. The form
definition and the plan/review prompts own the shape; the brief owns the values.

### D3 — The card carries one title, at most one supporting line and one domain line

The form definition says the article title is the main text, centred and sized to
fill the frame, at most one supporting line and one small line carrying the
article URL or blog domain (alvsanand.com); no Source, date, footer or chips. The
review prompts flag a take used as the title, missing URL/domain line, furniture,
half-empty frame or text unreadable at 600 px.

## Alternatives rejected

- **Use `CONTENT`/`Source` to infer the title and domain** — `CONTENT` is the post
  or article text and its `Source:` line is the cited external source, not the
  blog; both produced the rejected result.
- **Use the take as title** — the owner specifically rejected the take as the main
  text for an article image.
- **Hardcode `alvsanand.com` in the studio** — the caller supplies URL or domain;
  a second copy of the site domain in the workflow would drift.

## Risks

- **The live graph changes before/after the merge.** The Visual Studio Code nodes
  change, so applying the graph is manual; `TITLE`/`URL` also need the updated
  `visual_forms.md` on `main` and the adapter's updated plan prompts in the image.
  The registry/form files are read from `main`; the adapter image rebuilds on merge.
- **A caller that does not pass `TITLE`/`URL` fails loudly**, by design; #149 must
  pass both.
- **Legibility at 600 px is a visual check**, not a code gate.

## Open questions

- Whether the writer passes the full article URL or the bare blog domain is the
  writer's choice; the studio accepts either and derives the domain.

## Definition of done

- The trigger contract exposes `TITLE` and `URL`; `og_image` requires both, uses
  the title as main text and prints the domain line; no take, Source, date, footer
  or chips.
- Prompts, docs and the OpenSpec delta describe the article-title card.
- `openspec validate --all` passes and the pi-render tests pass.
- `[UNVERIFIED]` Live apply of the Visual Studio graph and a live `og_image` run
  after merge/apply.
