# Tasks

## 1. Article workflow

- [x] 1.1 `select_article_to_queue`: add `og_image` to the pending check while keeping
      `REQUESTED_ASSETS` to the body hero types the Article Creator asks markers for.
- [x] 1.2 `derive_asset_plan`: include `{ SLOT: 'og_image', PLACEMENT: 'meta' }` in the
      `ASSETS` list; hero stays `lead`, figures stay `inline`.
- [x] 1.3 `split_pending_types`: handle the `meta` placement with `ASSET_TYPE=og_image`, empty
      `SLOT`, session `blog-<entry>-og`, `CONTENT` = title + article, `TITLE`, and the
      published `URL`.
- [x] 1.4 `execute_visual_studio`: map `CONTENT` with per-item override and add `TITLE` and
      `URL` to the sub-workflow inputs/schema.
- [x] 1.5 `build_commit_files`: require one approved PNG/JPEG `og_image` meta asset; commit
      it at `docs/img/<slug>-og_image.png`; write front matter `description`, `image` and
      `social: cards: false`; exclude meta assets from body insertion.
- [x] 1.6 `write_repo_files`: write the writer-owned `overrides/main.html` and patch
      `mkdocs.yml` `theme.custom_dir` idempotently; refuse to overwrite a foreign template.

## 2. Registry and docs

- [x] 2.1 `visual_types.json`: `og_image.aspect` -> `1200:630` for exact 1200x630 output.
- [x] 2.2 `docs/agent/n8n.md`: update the `og_image` frame text and document the article
      lane's meta card, front matter, site override and RSS/LinkedIn effect.
- [x] 2.3 OpenSpec change deltas for `content-writer` and `visual-studio`.

## 3. Offline verification

- [x] 3.1 `node --check` every changed Code node's extracted `jsCode`, and confirm both
      graph copies (`nodes` and `activeVersion.nodes`) are identical.
- [x] 3.2 Run the changed Code nodes against stub inputs:
      `select_article_to_queue` adds `og_image` to pending without adding it to
      `REQUESTED_ASSETS`; `derive_asset_plan` emits the meta slot; `split_pending_types`
      emits the og_image session/title/URL; `build_commit_files` writes the front matter,
      description, image path and meta asset without a body marker; `write_repo_files`
      patches a stub `mkdocs.yml` and template idempotently and refuses a foreign template.
- [x] 3.3 `openspec validate --all`.
- [x] 3.4 Inspect the diff; no workflow unit test added per repository policy.

## 4. Live verification

- [ ] 4.1 `[UNVERIFIED live]` Apply `article_content_writer` after owner approval and publish
      one article end to end; confirm the committed front matter, `docs/img/*-og_image.png`
      is 1200x630, `overrides/main.html` and `mkdocs.yml` are committed once.
- [ ] 4.2 `[UNVERIFIED live]` Build the site and confirm the post page emits the article's
      `og:image`/`og:description`, the RSS item's enclosure points at the image, and an
      own-blog `POST_MEDIA=BLOG_IMAGE` run downloads that image.
