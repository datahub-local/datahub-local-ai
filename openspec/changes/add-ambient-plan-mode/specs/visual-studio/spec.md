# visual-studio delta

## ADDED Requirements

### Requirement: A plan is a sequence or one frame

The plan turn SHALL take a mode from the request — `sequence` or `ambient` — and SHALL NOT infer it
from the content. `sequence` SHALL apply when the format is a deck, the request declares a scene
count, the chosen form is `story`, or — when no form is chosen — the type declares an intro scene;
any other request SHALL be `ambient`. A chosen form SHALL decide before the type does: a one-frame
form plans one page whatever the type declares. A plan read without a mode SHALL be read as
`sequence`, so a caller that does not name one keeps the behaviour it had.

In `sequence` mode the plan SHALL carry ordered scenes, each with a transition, and a close that is
the last thing on screen. In `ambient` mode the plan SHALL describe one frame: the parts of that page,
each with what it says, where it sits and how it moves in place; it MUST NOT require a transition, an
opening title scene or a closing slide, and its close SHALL be the last line the page prints with its
Source. A part MAY be answered as a `beat` and a plan MUST NOT be rejected for using the sequence
vocabulary's field name.

The plan prompt, the plan-options prompt and the reviewers SHALL each be told the mode, so a plan is
judged as the thing it was asked to be.

#### Scenario: A blog hero is planned as one page

- **WHEN** `svg_wide` or `figure` is requested with no scene count and no intro scene
- **THEN** its plan is `ambient`, with parts and no transitions
- **AND** its close is the page's last line, not a following slide

#### Scenario: A feed video keeps its scenes

- **WHEN** a type declaring an intro scene is requested
- **THEN** its plan is `sequence`, with ordered scenes and a transition on each
- **AND** the close is the last thing on screen

#### Scenario: A pinned story is a sequence on any type

- **WHEN** the composer or a row pins `story` for an ambient type
- **THEN** the plan body carries `sequence`
- **AND** the plan is not planned as one page

#### Scenario: No mode is a sequence

- **WHEN** a caller sends a plan request without a mode
- **THEN** the plan is parsed as `sequence`
- **AND** every existing caller's behaviour is unchanged

#### Scenario: A sequence field name in an ambient plan

- **WHEN** an ambient plan answers each part as `beat`
- **THEN** it is read as `part`
- **AND** the plan is not rejected for the field name alone

### Requirement: A one-page figure is read, not watched

A one-page artifact that a text column shows inline SHALL be complete when it arrives: every part
SHALL be at its final place and legible within two seconds, and no part SHALL appear because another
finished. Its idle motion SHALL move light, strokes or the field only; it MUST NOT move settled text,
and no sweep or scan SHALL cross a label.

The page SHALL carry at most 25 words besides labels and the Source, with no element over six words,
and its smallest text SHALL be legible at the width the column renders it — for a 1280-wide page,
about half size, so no glyph SHALL fall under 1.6 % of the canvas width (about 20 units at 1280). It
MUST NOT carry deck chrome: part numbers counting its own layout, a product-category eyebrow,
viewfinder corners, or a footer strip that states a verdict the post argues later. It SHALL show what
the prose cannot — a mechanism, a shape or a comparison — and MUST NOT restate a table, a list or the
post's conclusion as text.

The mode describes the plan's shape only; it MUST NOT make a still type animate. Whether the artifact
moves is the type's declaration: an animated SVG settles its parts in place, and a still figure is
composed complete and carries no animation because its plan is ambient.

An article SHALL carry one moving visual, its lead; a section figure SHALL be still.

#### Scenario: A page that builds for five seconds

- **WHEN** a part is still arriving, or not in its final place, two seconds after the page loads
- **THEN** the review rejects the page
- **AND** the correction brings every part to its place inside the bound

#### Scenario: Slide chrome on a comparison

- **WHEN** a page numbers its own parts, prints a category eyebrow, draws viewfinder corners, or
  closes with a footer strip stating the post's later verdict
- **THEN** the review rejects it
- **AND** the page carries only its parts and its Source

#### Scenario: A figure that repeats the table

- **WHEN** a page renders, as text or cards, a list or table the post already gives the reader
- **THEN** the plan is the weaker choice and the render is a finding
- **AND** the figure shows the mechanism the post cannot show in prose

#### Scenario: Copy past the page budget

- **WHEN** a page carries more than 25 words besides labels and the Source
- **THEN** the review rejects it
- **AND** the words are cut or the figure is replaced, never set smaller

#### Scenario: Text smaller than the column

- **WHEN** the smallest type on a 1280-wide page is under about 20 units
- **THEN** it is illegible at column width and the review rejects it

#### Scenario: Idle motion over settled text

- **WHEN** a camera move, drift or scan crosses a label after the page has settled
- **THEN** the review rejects it
- **AND** the motion is confined to the field or the decoration

#### Scenario: A second moving visual

- **WHEN** a section figure animates beside the article's lead
- **THEN** it is a finding, because the article carries one moving visual

#### Scenario: An ambient plan on a still type

- **WHEN** a type declared as a still figure is planned `ambient`
- **THEN** the artifact is composed complete and animates nothing
- **AND** the plan does not add motion the type does not declare

#### Scenario: Type under the legibility bound

- **WHEN** the smallest glyph on a 1280-wide page is under about 20 units
- **THEN** it is illegible at column width and the review rejects it

### Requirement: A form option fits the artifact's container

A form offered before the plan SHALL be one the artifact's container can hold. A rendered video's
options SHALL carry motion for its whole length, and `poster` — a 6 s one-card GIF with its own type
— SHALL NOT be offered for a rendered video of any other length. An option that contradicts the
container SHALL be dropped before the card is built, and a submission naming it SHALL fall back to
the recommendation rather than be rendered.

#### Scenario: A 30 s video never offers a poster

- **WHEN** the requested artifact is a rendered video of 30 s
- **THEN** no option's form is `poster`
- **AND** every option carries motion for the whole 30 s

#### Scenario: A stale card names a poster

- **WHEN** a submission picks `poster` for a rendered video
- **THEN** the run uses the recommendation, or the first option the container can hold
- **AND** no poster is rendered for that video

#### Scenario: A chosen one-frame form plans one page

- **WHEN** a video type with a declared intro scene is planned for a chosen one-frame form
- **THEN** its plan mode is `ambient`
- **AND** the type's intro scene does not override the chosen form

## MODIFIED Requirements

### Requirement: A visual is authored by one agent

For an `animation`, `animation_linkedin` or `deck` type the system SHALL produce the
asset by having the composer agent author a composition from the request's content and
render it, without a typed content spec and without a template or layout the workflow
selects. The workflow MUST NOT send the agent a form to fill; it sends the content, the
requested form, the style, the output budget and the shared motion rules.

#### Scenario: An animation is authored, not templated
- **WHEN** an `animation` asset is requested
- **THEN** the composer agent authors the composition
- **AND** the workflow performed no markup generation of its own

#### Scenario: The agent plans before it builds
- **WHEN** the composer authors an asset
- **THEN** it first states a plan (form, style, and the scenes of its sequence or the parts of its one frame)
- **AND** the plan is recorded with the run

#### Scenario: The brief carries the motion rules
- **WHEN** the composer authors any asset
- **THEN** the brief carries the shared motion rules
- **AND** the workflow did not restate them in its own logic

### Requirement: The form vocabulary is one file

The system SHALL define its visual forms, and what each one asks the composer to
build, in a single committed vocabulary. The composer's brief SHALL carry it, and the
classification that chooses a hook and MAY override the hook's default form SHALL read
the same vocabulary. A workflow MUST NOT restate the definitions in its own logic, and
the `FORCE` enum SHALL name exactly the vocabulary's forms plus `auto`. The vocabulary
SHALL state, for each form, whether it is a sequence or one frame; `story` SHALL be the
only sequential form.

#### Scenario: A forced form arrives with its definition

- **WHEN** a request pins a form with `FORCE`
- **THEN** the brief names that form and carries the vocabulary that defines it
- **AND** the definition is the one committed copy, not restated by the workflow

#### Scenario: The judge overrides with a defined form

- **WHEN** the classification overrides a hook's default form
- **THEN** it chooses from the vocabulary it was injected
- **AND** the chosen form is one the studio accepts

#### Scenario: The enum and the vocabulary agree

- **WHEN** the `FORCE` enum is declared
- **THEN** it is the vocabulary's forms plus `auto`
- **AND** a form the vocabulary does not define is rejected

#### Scenario: The vocabulary names the temporal shape

- **WHEN** the form vocabulary is read
- **THEN** every form except `story` is stated as one frame
- **AND** `story` is stated as the only sequence
