# Design

## Context

`visual_types.json` already declares `og_image` as an agent-authored static PNG at 1.91:1
(1200x628) with `form: og_image`, and `visual_studio` already accepts `TITLE` and `URL` for
it. The article lane (`article_content_writer`) asks Visual Studio for a body hero and
section figures, commits SVGs under `docs/img/`, and writes only `date`, `authors` and
`categories` front matter. mkdocs-material's `social` plugin emits its own `og:image` and
`og:description`; mkdocs-rss-plugin reads `page.meta.image` and `page.meta.description`.

## Gate findings

Verified by reading the code and the site repository, not inferred:

1. `visual_studio.workflow.json`'s `normalize_input` reads `TITLE` and `URL`;
   `build_author_brief` for `og_image` replaces the take block with the article title and
   derived blog domain and refuses a missing either.
2. `build_author_brief` derives `width = VIEWPORT` and `height = round(width * ah / aw)`;
   `1.91:1` at viewport 1200 gives 1200x628, so `1200:630` is needed for exact 1200x630.
3. `execute_article_creator` and `execute_article_outline` pass `REQUESTED_ASSETS` to the
   Article Creator, and `parse_article` requires one marker per requested type. Putting
   `og_image` in `REQUESTED_ASSETS` would demand an unwanted body marker.
4. `if_all_assets_approved` and `build_commit_files` read the plan's `REQUESTED_ASSETS`;
   `derive_asset_plan` builds that from the row's hero plus figure slots.
5. `build_commit_files` currently treats every non-`inline` asset as a lead inserted into
   the body, so the meta card needs its own placement and filtering.
6. mkdocs-material's social plugin skips a page when `social.cards: false` and base.html has
   an `extrahead` block; alvsanand's `mkdocs.yml` has no `custom_dir` or `overrides/`.
7. mkdocs-rss-plugin's `get_image()` prefers `page.meta.image`, resolves `/img/...` against
   `site_url`, and `get_description_or_abstract()` prefers `page.meta.description`. Local
   image length is unresolved (`None` -> enclosure `length="0"`), which is acceptable.
8. `linked_in_post_sharing`'s `BLOG_IMAGE` path downloads `download_content.ogImageUrl`, and
   `find_og_image_url` matches `property="og:image" content="..."`.

## Decisions

### D1 — The article lane owns the site override, not a separate blog change

The owner chose that the writer workflow commits `overrides/main.html` and the
`theme.custom_dir` patch in the same publish commit. The override template carries an
ownership marker and is only rewritten when that marker is present; a foreign `main.html`
stops the commit rather than being clobbered. Both writes are idempotent so later articles
do not touch them.

### D2 — The preview card is a meta plan slot, not an article marker

`select_article_to_queue` keeps `REQUESTED_ASSETS` as body hero types for the Article
Creator and checks `og_image` separately in the pending set. `derive_asset_plan` always adds
`{ SLOT: 'og_image', PLACEMENT: 'meta' }`; its output `REQUESTED_ASSETS` includes it for the
publish gate and commit. `split_pending_types` asks the studio for it with ignored `SLOT`,
its own `SESSION_ID`, `CONTENT` (title + article), `TITLE` and `URL`. `build_commit_files`
filters meta assets out of lead/figure body insertion and requires exactly one PNG/JPEG
`og_image`.

### D3 — Description is the opening prose paragraph, computed in code

The draft has no description field. `build_commit_files` strips headings, fences, markers,
images, HTML, list/table/quote lines and inline markdown, takes the first non-empty prose
paragraph, collapses whitespace and cuts at a word boundary beyond 200 characters. This keeps
the description tied to the article text and avoids a second model call.

### D4 — Page tags come from the override block; social card generation is disabled per page

Article front matter sets `social: cards: false` so the social plugin emits neither its
generated card nor its tags. The override's `extrahead` block emits `og:*` and Twitter tags
only for pages carrying `page.meta.image`; all other pages keep the theme's existing social
tags. `og:image` and `twitter:image` are absolute URLs built from `config.site_url`.

### D5 — Exact 1200x630 frame

`visual_types.json` changes `og_image.aspect` from `1.91:1` to `1200:630`. No adapter change
is needed: the studio's brief computes width 1200 and height 630 from the ratio and passes
both into the render request; the adapter conforms the final PNG to that frame.

## Risks

- A site repository that later gains a hand-written `overrides/main.html` without the
  ownership marker will make the writer fail before committing. This is intentional: merging
  two templates silently is worse than failing loudly.
- `social: cards: false` also stops the social plugin from generating a shared card for the
  post; the committed `og_image` replaces it. Other pages keep their cards.
- The blog's RSS enclosure length is `0` for local files because mkdocs-rss-plugin resolves
  local lengths relative to the page source path and the image is referenced at the site
  root; the URL and MIME type remain correct.

## Open questions

None.

## Definition of done

- Both `article_content_writer` graph copies carry the changed nodes, agree with each other,
  and parse under `node --check` for every changed Code node.
- `visual_types.json` and `docs/agent/n8n.md` match the implementation.
- `openspec validate --all` passes.
- Live apply and a real own-blog post's page/RSS/LinkedIn download remain
  `[UNVERIFIED live]` until the owner applies the workflow and publishes a post.
