# Spec Delta

## MODIFIED Requirements

### Requirement: Types are declared in a registry

The system SHALL define its visual artifact types in a declarative registry, and each
type MUST declare how it is authored and its output format. Adding or changing a type
MUST be a registry change, not a change to the rendering logic. The registry SHALL
declare `image` (authored by the image model, png), `image_wide` (the same raster at
16:9), `animation` (authored by the composer agent, mp4), `animation_linkedin` (authored
by the composer agent, gif, inside the platform's GIF cap), `animation_linkedin_video`
(authored by the composer agent, mp4, at the feed's aspect), `tiles` (authored by the
composer agent, a looping tiled pattern drawn by a seeded walk, mp4, at the feed's
aspect), `tiles_wide` (the same loop at 16:9), `svg` (authored by the composer agent, a
self-contained animated SVG), `svg_wide` (the same animated SVG at 16:9), `sketch`
(authored by the composer agent, a hand-drawn diagram whose strokes draw themselves on,
mp4 at 16:9), `sketch_svg` (the same drawing as a self-contained animated SVG at 16:9),
`figure`
(authored by the composer agent, a self-contained static SVG at 16:9 that illustrates the
section brief it was given), `deck` (authored by the composer agent, a self-contained HTML
presentation that the same run also renders to mp4), `launch_card` (authored by the
composer agent, a still png at the announcement frame) and `og_image` (authored by the
composer agent, a still png at 1.91:1 pinned to the `og_image` form).

A type MUST NOT require a frozen final frame: an animated type's declared budget SHALL
NOT mandate a hold during which nothing moves. A type whose shape is a continuous pattern
rather than a sequence SHALL declare no per-scene floor, and its frames SHALL follow the
rate it declares, so its length is a registry value.

#### Scenario: Registry drives the work
- **WHEN** the workflow starts
- **THEN** the set of artifacts to produce comes from the registry, not from hard-coded branches

#### Scenario: Unknown type
- **WHEN** a requested type is not in the registry
- **THEN** the request is rejected with a reason naming the unknown type
- **AND** no asset is produced for it

#### Scenario: No type mandates a frozen frame
- **WHEN** an animated type's budget is read
- **THEN** it declares no frozen-hold requirement
- **AND** the brief asks for an ambient idle rather than a still final frame

#### Scenario: A still type declares no clip
- **WHEN** the still raster type is read
- **THEN** it declares no per-scene floor and no frame budget beyond the single frame
  it ships

#### Scenario: A sketch declares no scene plan
- **WHEN** a sketch type is read
- **THEN** it declares no per-scene floor and no intro scene
- **AND** a caller's scene count does not stretch it
- **AND** the composer's own storyboard may still sequence the drawing, because the registry
  constrains what a type declares, not what a form forbids

#### Scenario: A pattern loop declares no scene floor
- **WHEN** a tiling type is read
- **THEN** it declares no per-scene floor
- **AND** a caller's scene count does not stretch it, because its shape is one continuous
  field

### Requirement: Every trigger speaks one contract

The workflow SHALL expose the same parameter contract on every trigger — a sub-workflow
call, an HTTP API webhook and a form — taking `CONTENT` (the source text, required),
`ASSET_TYPES`, `FEEDBACK`, `FORCE` and `STYLE`, and MAY also take `SCENES`,
`EXTRA_PROMPT` and `SESSION_ID`. `FORCE` SHALL be one of `auto`, `diagram`, `story`,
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

## ADDED Requirements

### Requirement: An og_image is a link-preview card

The registry SHALL declare an `og_image` type: authored by the composer agent, a static
`png` at 1.91:1, pinned to the `og_image` form. The form SHALL be a link-preview card with
one headline centred on the canvas and sized to fill the frame, at most one supporting
line, legible at 600 px wide, and none of the poster or launch furniture: no Source line,
no date, no footer and no chips. The type's pinned form MUST be honoured ahead of a
caller's `FORCE`, so the composer cannot fall back to `poster` or `launch` for it.

#### Scenario: The link-preview card carries only its headline and one supporting line
- **WHEN** a request asks for `og_image`
- **THEN** the rendered still is a png over a 1200x630-class frame at 1.91:1
- **AND** its headline is centred and sized to fill the frame
- **AND** it carries at most one supporting line, with no Source line, no date, no footer
  and no chips

#### Scenario: A forced og_image is honoured
- **WHEN** a request sets `FORCE=og_image`
- **THEN** the authored asset is the link-preview card

#### Scenario: The pinned form cannot be substituted
- **WHEN** an `og_image` request also carries `FORCE=poster` or `FORCE=launch`
- **THEN** the authored asset still uses the `og_image` form
- **AND** the requested pin is not silently used

#### Scenario: The card reads at link-preview width
- **WHEN** the still is viewed at 600 px wide
- **THEN** the headline remains legible
- **AND** a still that adds poster furniture or leaves the frame half empty is a finding
  the review can name
