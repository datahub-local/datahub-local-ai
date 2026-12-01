# Spec Delta

## MODIFIED Requirements

### Requirement: The queue carries the classified hook and visual intent

The queue SHALL carry, per article, the hook the classification returned, as a field of
the row. The writer's visual-form answer SHALL NOT be written back to the row: it is a
hint for the studio, and a non-empty `VISUAL_FORM` on the row SHALL be read as a human
pin. The media kind SHALL NOT be part of the classified intent: an admitted row's media is
animated, and a still image is only the fallback when the animated asset cannot be
produced. A later reader MUST NOT recover the hook from prose the generator was given.

#### Scenario: Hook is a field

- **WHEN** an article is admitted to the queue
- **THEN** its hook is stored as a field of the row
- **AND** a reader gets it without parsing a prompt string

#### Scenario: Intent is a field

- **WHEN** an article is admitted to the queue
- **THEN** its hook is stored on the row
- **AND** the writer's visual form and scene count are not written to the row
- **AND** a non-empty `VISUAL_FORM` or `SCENES` cell is read as a human pin
- **AND** no motion flag is stored or read

### Requirement: A post's media is animated unless a row overrides it

An admitted row's media SHALL be animated: the curator SHALL write the media field as
animated for every row it admits and for every row it backfills, and a classification
MUST NOT select a still. An animated post SHALL request the 30-second
`animation_linkedin_video` type; the writer's visual form is a hint and the studio's form
stage chooses the shape. A non-empty `VISUAL_FORM` on the row SHALL pin the form and skip
the form stage. A manually declared media value on a row SHALL override the animated
default, so a hand-set row keeps its behaviour, and a still image SHALL be the fallback
when the animated asset cannot be produced. A failed animated asset SHALL be reported to
the reviewer with the reason it failed, and the reviewer MAY ask for it to be
re-authored. That ask SHALL be bounded in time, and a report that is not answered within
its bound SHALL take the still fallback, so an unanswered failure MUST NOT hold the post.

#### Scenario: An admitted row is animated

- **WHEN** a row is admitted to the queue
- **THEN** its media field is animated
- **AND** an animated run requests `animation_linkedin_video`

#### Scenario: A row's form pins the shape

- **WHEN** a row carries a non-empty `VISUAL_FORM`
- **THEN** that form is used and the form stage is skipped

#### Scenario: A manual override still wins

- **WHEN** a row carries a manually declared media value
- **THEN** it overrides the animated default

#### Scenario: A failed animation falls back to a still

- **WHEN** the animated asset cannot be produced for a row
- **THEN** the still-image path is used
- **AND** the post is not blocked

#### Scenario: The reviewer may ask for the failed animation again

- **WHEN** the animated asset could not be produced for a row
- **THEN** the report names the reason it failed and offers a re-author
- **AND** a re-author request produces the asset for the same article

#### Scenario: An unanswered report takes the still

- **WHEN** the failure report is not answered within its bound
- **THEN** the still-image path is used
- **AND** the post is not held by the unanswered report

## ADDED Requirements

### Requirement: The visual brief carries the article source

When an animated post is approved for media, the post lane SHALL pass the article markdown
from `download_content` to Visual Studio as `SOURCE`, beside the post text. The studio
SHALL use it to offer what-to-show focuses; a brief carrying only the post is not enough to
show a section the post summarizes.

#### Scenario: The source is passed
- **WHEN** an animated post is approved for media
- **THEN** the studio receives the article markdown as `SOURCE`
- **AND** the form options can choose a section from it

### Requirement: The writer's form is a hint, not the decision

The post writer's form answer SHALL be passed to the visual studio as a suggestion. It
SHALL NOT be written back to the row as a force, and it SHALL NOT decide the studio's form.
A missing answer, or an id the writer's form list does not carry, SHALL leave the
suggestion empty rather than fail the post. A non-empty `VISUAL_FORM` on the row SHALL be
read at run start as a human pin and SHALL win.

#### Scenario: A writer-only form is not a pin
- **WHEN** the writer answers `story` and the row carries no human form
- **THEN** the studio's form stage runs with `story` as one suggestion
- **AND** a later run does not read the previous run's answer as a human pin

#### Scenario: The writer answers no form
- **WHEN** the post answer carries no `<form>` tag, or an id the brief's list does not carry
- **THEN** the run continues with no suggestion
- **AND** the studio's form stage decides the form

#### Scenario: A human pins a form
- **WHEN** a person writes `story` into the row's `VISUAL_FORM`
- **THEN** the form stage is skipped and `story` is used

### Requirement: An animated post requests the video type

For `POST_MEDIA=ANIMATED` the post lane SHALL request `animation_linkedin_video` (30 s,
4:5) rather than map the form to the 6-second `poster_gif`. `poster_gif` SHALL remain a
supported type for an explicit poster request.

#### Scenario: A news reaction with features
- **WHEN** a news-reaction post is approved for animated media
- **THEN** the studio is asked for the 30-second video, and the form stage decides among
  the forms that fit the announcement

#### Scenario: A one-claim poster is wanted
- **WHEN** a caller explicitly requests `poster_gif`
- **THEN** the 6-second poster remains available and its declared `poster` form is used

### Requirement: The retry card offers to keep the form

The animated media retry card SHALL carry a Form choice between keeping the rejected
asset's form and focus (the default) and choosing new options. The kept form and focus
SHALL be sent to Visual Studio; the studio SHALL skip its form card. A retry that asks for
new options SHALL run the form stage and offer candidates.

#### Scenario: Retry after a copy or motion correction
- **WHEN** a person retries a rejected animation without asking for a new form
- **THEN** the form card does not appear
- **AND** the same form and focus are authored with the correction

#### Scenario: Retry after a wrong shape
- **WHEN** a person retries and asks for a new form
- **THEN** the studio posts the form card with new candidates
