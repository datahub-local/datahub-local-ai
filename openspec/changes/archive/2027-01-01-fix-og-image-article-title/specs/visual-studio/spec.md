# Spec Delta

## MODIFIED Requirements

### Requirement: Every trigger speaks one contract

The workflow SHALL expose the same parameter contract on every trigger — a sub-workflow
call, an HTTP API webhook and a form — taking `CONTENT` (the source text, required),
`ASSET_TYPES`, `FEEDBACK`, `FORCE` and `STYLE`, and MAY also take `SCENES`,
`EXTRA_PROMPT` and `SESSION_ID`, plus `TITLE` and `URL` for an `og_image` (the article
title and the article URL or blog domain). `FORCE` SHALL be one of `auto`, `diagram`, `story`,
`data`, `poster`, `code`, `chart`, `timeline`, `quote`, `ui`, `manga`, `retro`,
`launch`, `sketch`, `tiles` or `og_image`, and `STYLE` SHALL name a brand scheme. `SCENES` SHALL be an optional positive
integer requesting a sequence, and when it is blank the composer's own storyboard SHALL
decide the scene count. `EXTRA_PROMPT` SHALL be optional free text appended to the brief
after the content and the rules. `SESSION_ID` SHALL be an optional session identifier:
when it is present the run SHALL continue that session, and when it is blank the run SHALL
use an identifier scoped to the run so the request is isolated. The workflow MUST NOT read
caller state from a table or sheet to decide what to produce; everything it needs arrives
on the trigger.

`image` is not a form: it is the raster authoring medium, selected by the requested
asset type, and a still is the fallback when the composer fails.

#### Scenario: Same contract on every surface
- **WHEN** the same parameters arrive via the API webhook, the form or a sub-workflow call
- **THEN** the same asset set is produced

#### Scenario: Missing content
- **WHEN** a request arrives without `CONTENT`
- **THEN** the request fails naming the missing parameter

#### Scenario: An unknown force fails loudly
- **WHEN** a request carries a `FORCE` outside the enum
- **THEN** the request fails naming the value
- **AND** no asset is produced

#### Scenario: An extra prompt is passed through
- **WHEN** a request carries `EXTRA_PROMPT`
- **THEN** the brief given to the composer ends with it verbatim
- **AND** a request without it produces a brief with no empty section

#### Scenario: A session is continued
- **WHEN** a request carries a `SESSION_ID`
- **THEN** the run addresses its artifact under that identifier and continues that session

#### Scenario: A run without a session id is isolated
- **WHEN** a request carries no `SESSION_ID`
- **THEN** the run uses an identifier scoped to that run

#### Scenario: A pinned form needs no free text
- **WHEN** a request pins a form through `FORCE` and carries no `EXTRA_PROMPT`
- **THEN** the brief is shaped by that form and its definition
- **AND** free text is not the only channel by which a shape can be asked for

### Requirement: An og_image is a link-preview card

The registry SHALL declare an `og_image` type: authored by the composer agent, a static
`png` at 1200x630 (aspect `1200:630`), pinned to the `og_image` form. The form SHALL be a
link-preview card for an article: the caller's article title SHALL be the only headline,
centred on the canvas and sized to fill the frame, with at most one supporting line and one
small line carrying the caller's article URL or blog domain (alvsanand.com); the text
SHALL be legible at 600 px wide and the card SHALL carry none of the poster or launch
furniture: no Source line, no date, no footer and no chips. The card SHALL carry at most 3
text blocks and 20 words in all, and no headline other than the caller's article title.
The form definition and the critic SHALL reject more than 3 text blocks or 20 words, any
Source, date, footer or chips, or a headline other than the caller's article title. The
studio SHALL take `TITLE` and `URL` (the article URL or blog domain) from the caller and
MUST refuse an `og_image` request missing either field, naming the missing field. The
composer's brief for an `og_image` SHALL carry the caller's title, the derived domain
line, style, frame, brand and reviewer feedback, and SHALL NOT carry the article body,
the Source line, the motion rules or any other form's definition. The card SHALL be the
article's link-preview image only and SHALL NOT be used as the article's lead, hero or
main body picture; the article's body hero and figures remain its explanatory visuals,
and the form, plan and composition critics SHALL reject a card used as the article's
main visual. The type's pinned form
MUST be honoured ahead of a caller's `FORCE`, so the composer cannot fall back to `poster`
or `launch` for it.

#### Scenario: The link-preview card carries only its headline and one supporting line
- **WHEN** a request asks for `og_image` with `TITLE` and `URL`
- **THEN** the rendered still is a 1200x630 png
- **AND** its only headline is the caller's article title, centred and sized to fill the
  frame
- **AND** it carries at most one supporting line and one small line for the article URL
  or blog domain, with no Source line, no date, no footer and no chips
- **AND** it carries at most 3 text blocks and 20 words in all

#### Scenario: The og_image brief is card-only
- **WHEN** an `og_image` request carries the article `CONTENT` and a `SOURCE` line
- **THEN** the composer's brief carries the title, derived domain, style, frame, brand and
  reviewer feedback
- **AND** it carries no article body, no Source line, no motion rules and no other form's
  definition

#### Scenario: The card over budget or with furniture is rejected
- **WHEN** a card carries more than 3 text blocks or more than 20 words, any Source, date,
  footer or chips, or a headline other than the caller's article title
- **THEN** the form definition and the critic reject it as a finding

#### Scenario: An og_image never stands in as the article's main picture
- **WHEN** a card is proposed or reviewed as the article's lead, hero or main body visual
- **THEN** the plan and composition critics reject it as a finding
- **AND** the article's own hero and figures remain its explanatory visuals

#### Scenario: The main text is the article title, not the take
- **WHEN** an `og_image` request carries both `TAKE` and `TITLE`
- **THEN** the card's main text is `TITLE`
- **AND** the take is not drawn as the headline

#### Scenario: A missing title or URL fails by name
- **WHEN** an `og_image` request carries no `TITLE` or no `URL`
- **THEN** the request fails naming the missing field
- **AND** no card is rendered

#### Scenario: The article writer requests the card with its title and URL
- **WHEN** the Article Content Writer requests `og_image`
- **THEN** it passes the draft title in `TITLE` and the article URL or blog domain in `URL`
- **AND** the studio accepts the request

#### Scenario: A forced og_image is honoured
- **WHEN** a request sets `FORCE=og_image`
- **THEN** the authored asset is the link-preview card

#### Scenario: The pinned form cannot be substituted
- **WHEN** an `og_image` request also carries `FORCE=poster` or `FORCE=launch`
- **THEN** the authored asset still uses the `og_image` form
- **AND** the requested pin is not silently used

#### Scenario: The card reads at link-preview width
- **WHEN** the still is viewed at 600 px wide
- **THEN** the article title remains legible
- **AND** it fills the frame rather than leaving it half empty
