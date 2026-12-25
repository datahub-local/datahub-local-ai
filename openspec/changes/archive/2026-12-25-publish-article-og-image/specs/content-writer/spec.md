# content-writer delta

## ADDED Requirements

### Requirement: Every published article carries its own link-preview image and description

Every article plan SHALL include an `og_image` meta asset (`PLACEMENT: meta`) in addition to
the body hero and figure slots. The body marker set passed to the Article Creator SHALL NOT
include `og_image`; the pending check, the plan output, the publish gate and the commit
SHALL include it. The studio request SHALL carry the article title and its published URL
for `og_image` in its own session, and the asset SHALL be reviewed and approved through the
same asset review path as the hero and figures.

The commit MUST require exactly one approved `og_image` asset whose content type is
`image/png` or `image/jpeg`, and MUST commit it at `docs/img/<slug>-og_image.png` without
inserting it into the article body. The article front matter MUST carry `description`
(derived from the article's first prose paragraph, length bounded, markdown and asset
markers stripped), `image: /img/<slug>-og_image.png`, and `social: cards: false`. The
site override SHALL be committed alongside the article: a writer-owned `overrides/main.html`
(or the directory named by `theme.custom_dir`) that emits the page's `og:title`,
`og:description`, `og:url`, `og:image` (absolute, 1200x630) and Twitter summary-card tags
when `page.meta.image` is present, plus `theme.custom_dir` in `mkdocs.yml` when absent. The
override writes MUST be idempotent and MUST stop the run rather than overwrite a foreign
`main.html`.

#### Scenario: Every published article gets a meta card and description

- **WHEN** an article is approved and its asset set is planned
- **THEN** the plan includes `og_image` with placement `meta`
- **AND** the publish commit includes `docs/img/<slug>-og_image.png`, front-matter
  `description`, `image` and `social: cards: false`
- **AND** the article body carries no `og_image` marker or insertion

#### Scenario: The body marker set is unchanged

- **WHEN** the article is drafted
- **THEN** the Article Creator receives only the body hero types in its requested marker set
- **AND** the draft is not required to carry an `og_image` marker

#### Scenario: The card reaches the page and the feed

- **WHEN** the site builds a published article
- **THEN** the page emits the article's absolute `og:image` and its own `og:description`
- **AND** the RSS item enclosure points at the article image and its description is the
  article description
- **AND** mkdocs-material's generated social card is not emitted for the page

#### Scenario: A foreign site template or bad card stops the commit

- **WHEN** `overrides/main.html` exists without the writer's ownership marker, or the
  approved `og_image` is missing or not PNG/JPEG
- **THEN** nothing is committed
- **AND** the run fails naming the problem

## MODIFIED Requirements

### Requirement: The published commit carries the requested asset set

The commit SHALL carry the assets the entry asked for, the figure slots its approved draft
carries, and the meta `og_image` card, and no others. An asset row whose type is not in that
set — a leftover from an earlier request, a retired figure slot, or a row written by hand —
SHALL NOT be committed, and the run SHALL report the types it left out rather than dropping
them silently. The requested set SHALL be derived once and read by every consumer, so the
set the draft is written for, the set the publish gate checks and the set the commit carries
cannot disagree. The k-th figure marker SHALL become the `figure_<k>` reference at that
position, with the section heading as alt text. A meta asset SHALL be committed at its
`docs/img/<slug>-<type>.<ext>` path and MUST NOT be inserted into the article body.

#### Scenario: A leftover asset row is not committed

- **WHEN** the entry holds an approved asset row for a type it no longer requests
- **THEN** that row is not among the committed files
- **AND** the run names the type it left out

#### Scenario: The requested set has one definition

- **WHEN** any node needs the entry's requested asset types or figure slots
- **THEN** it reads the set the plan derivation produced
- **AND** no second derivation exists to drift from it

#### Scenario: A requested asset is still committed

- **WHEN** every requested type, figure slot and the meta `og_image` have an approved row
- **THEN** each of them is committed, with the article, in one commit

#### Scenario: A figure marker and its row disagree

- **WHEN** a figure marker has no row or a figure row has no marker
- **THEN** the run fails loudly before committing
- **AND** nothing is committed

### Requirement: Publication requires the article and every requested asset approved

The system SHALL commit the article and all of its approved assets to the `alvsanand`
repository's default branch **only** when the article and every requested supported asset
are approved, including the meta `og_image`. The commit MUST place the article at
`docs/blog/posts/<YYYYMM>-<slug>.md` with the repository's front-matter (`date`,
`authors: [alvsanand]`, `categories`, `description`, `image`, `social: cards: false`),
commit each asset to the repository's image location, reference each body asset from the
article at its asset marker with alt text, and commit the idempotent site override and
`mkdocs.yml` `theme.custom_dir` change, in a single commit. The slug MUST be unique.

#### Scenario: All approved

- **WHEN** the article and every requested supported asset, including `og_image`, are approved
- **THEN** the article, all its assets and the site override are committed together in one commit to the default branch
- **AND** the article references each committed body asset with non-empty alt text
- **AND** the meta `og_image` is referenced by the front-matter `image`, not the article body

#### Scenario: Any artifact unapproved

- **WHEN** the article or any requested supported asset is not approved
- **THEN** nothing is committed to the repository

#### Scenario: A blocked publish is reported rather than silent

- **WHEN** the gate finds a requested asset that is not approved, including one with no row at all
- **THEN** nothing is committed
- **AND** a notice naming the entry and the blocking assets is delivered to Slack
- **AND** the run ends without waiting on a review

#### Scenario: Slug collision

- **WHEN** the derived slug already exists at the target path
- **THEN** the system disambiguates the slug rather than overwriting an existing post

#### Scenario: Commit fails

- **WHEN** the commit fails after all artifacts are approved
- **THEN** the entry is not marked published
- **AND** the failure is surfaced with the reason

#### Scenario: Concurrent commit on the default branch

- **WHEN** the commit is rejected because the default branch advanced during the run
- **THEN** the system re-reads the branch and retries once without force-pushing
- **AND** a second rejection is surfaced as a commit error, not retried indefinitely
