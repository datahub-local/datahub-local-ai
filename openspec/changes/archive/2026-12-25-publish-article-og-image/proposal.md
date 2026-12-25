# Proposal

## Why

Own-blog LinkedIn posts (`POST_MEDIA=BLOG_IMAGE`) download the published page's `og:image`.
On alvsanand.com that is the mkdocs-material `social` plugin's generated card: the same site
template on every post, no article image, and `og:description` falls back to the site tagline
because article front matter has no `description:` or `image:`. The article lane already
generates a wide hero and section figures, but they are SVGs (which LinkedIn rejects as an
`og:image`) and never reach the page metadata.

The article lane owns publishing, so it must generate and commit a 1200x630 raster preview
image and the page's own description with each article, and make the site emit those values
in `og:` tags and the RSS enclosure.

## What Changes

- Every article plan includes an `og_image` meta asset (`PLACEMENT: meta`) alongside the body
  hero and figure slots. `REQUESTED_ASSETS` passed to the Article Creator stays the body
  marker set, so no `og_image` marker is asked of the draft; the pending check, plan, publish
  gate and commit include the meta card.
- `split_pending_types` requests `og_image` from Visual Studio with the article title in
  `CONTENT`, `TITLE`, and the article's published URL in `URL`, in its own session. It is
  reviewed and approved through the existing asset review path.
- `build_commit_files` requires exactly one approved PNG/JPEG `og_image`, commits it at
  `docs/img/<slug>-og_image.png`, and writes front matter `description` (the first prose
  paragraph, markdown stripped, at most 200 characters), `image: /img/<slug>-og_image.png`
  and `social: cards: false`. The card is never inserted into the article body.
- `write_repo_files` writes the writer-owned `overrides/main.html` template and adds
  `theme.custom_dir: overrides` to `mkdocs.yml` when absent. The template emits the page's
  `og:title`, `og:description`, `og:url`, `og:image` (1200x630) and Twitter summary-card tags
  when `page.meta.image` is present; it refuses to overwrite a foreign `main.html`.
- The `og_image` registry type's aspect becomes `1200:630` so the rendered still is exactly
  1200x630.
- Update `docs/agent/n8n.md`.

## Capabilities

### Modified Capabilities

- `content-writer`: every published article carries a meta `og_image`, its own front-matter
  description/image, and the site override that publishes them in `og:` tags and RSS.
- `visual-studio`: the `og_image` type is a 1200x630 still and the trigger contract carries
  `TITLE` and `URL` for it.

## Non-goals

- No change to the post lane's `POST_MEDIA` selection or `download_content`; `BLOG_IMAGE`
  already reads the page's `og:image`.
- No change to the article draft prompts, the article body marker rules, or the figure plan.
- No new n8n workflow tests.

## Impact

- `agents/n8n/workflows/article_content_writer.workflow.json` (both graph copies):
  `select_article_to_queue`, `derive_asset_plan`, `split_pending_types`,
  `execute_visual_studio`, `build_commit_files`, `write_repo_files`.
- `agents/n8n/datasets/visual_types.json`: `og_image.aspect` -> `1200:630`.
- `docs/agent/n8n.md`: the `og_image` frame and the article lane's link-preview flow.
- Live apply of the article workflow is required and must be asked for first; the dataset is
  read from `main` through `DownloadTemplate`.
