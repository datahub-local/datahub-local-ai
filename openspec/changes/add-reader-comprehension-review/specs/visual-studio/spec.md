# Spec Delta

## MODIFIED Requirements

### Requirement: Every trigger speaks one contract

The workflow SHALL expose the same parameter contract on every trigger — a sub-workflow
call, an HTTP API webhook and a form — taking `CONTENT` (the source text, required),
`ASSET_TYPES`, `FEEDBACK`, `FORCE` and `STYLE`, and MAY also take `SCENES`,
`EXTRA_PROMPT`, `SESSION_ID`, `TAKE`, `AUDIENCE` and `ROLE`. `FORCE` SHALL be one of `auto`, `diagram`, `story`,
`data`, `poster`, `code`, `chart`, `timeline`, `quote`, `ui`, `manga`, `retro`, `launch`,
`sketch` or `tiles`, and `STYLE` SHALL name a brand scheme. `SCENES` SHALL be an optional positive
integer requesting a sequence, and when it is blank the composer's own storyboard SHALL
decide the scene count. `EXTRA_PROMPT` SHALL be optional free text appended to the brief
after the content and the rules. `SESSION_ID` SHALL be an optional session identifier:
when it is present the run SHALL continue that session, and when it is blank the run SHALL
use an identifier scoped to the run so the request is isolated. `TAKE` SHALL be an optional
one-line statement of the claim the clip makes, and when it is blank the composer SHALL
state the take in its plan. `AUDIENCE` SHALL be optional and, when present, SHALL name one
level the committed reader definitions declare; a blank level SHALL read as `MEDIUM`, and an
unknown value SHALL fail the request naming it. `ROLE` SHALL be optional free text naming the
reader's angle, and a blank role SHALL mean the level alone. The workflow MUST NOT read
caller state from a table or sheet to decide what to produce; everything it needs arrives
on the trigger.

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

#### Scenario: A declared take reaches the composer
- **WHEN** a request carries `TAKE`
- **THEN** the brief carries it as a declared block before the content
- **AND** the plan states that take

#### Scenario: A blank take is the composer's to state
- **WHEN** a request carries no `TAKE`
- **THEN** the plan states the take the clip makes
- **AND** the title is judged against that take

#### Scenario: A blank audience is the feed's reader
- **WHEN** a request carries no `AUDIENCE`
- **THEN** the reader profile is `MEDIUM`

#### Scenario: An unknown audience fails by name
- **WHEN** a request names a level the committed definitions do not declare
- **THEN** the request fails naming the value
- **AND** no asset is produced

#### Scenario: A role is an angle, not a level
- **WHEN** a request carries `ROLE`
- **THEN** the reviewer takes that angle on the declared level
- **AND** the level still decides what may be assumed

### Requirement: A request may carry a scene plan

An authoring request SHALL be able to declare how many scenes the authored visual
should carry, and the brief delivered to the composer SHALL state that the content
be rendered as one item per scene. WHEN the request declares more than one scene,
the brief SHALL also ask for an opening title scene that names the subject and states
the take, placed before the declared scenes, so the authored visual carries the
declared count plus the title. WHEN the request declares exactly one scene, the brief
SHALL NOT ask for a title scene.

When the request declares no scene count, the composer SHALL choose its own
storyboard. If the requested type declares that it sequences content
(`introScene`), the brief SHALL still ask for an opening title scene that names the
subject and states the take — the company, product or technology the post is about,
and the claim the clip makes about it — before the content scenes; the content scene
count remains the composer's. A type that does not declare `introScene` SHALL NOT be
asked for one.

The title scene's take SHALL be the request's `TAKE` when it carries one, and otherwise
the take the composer states in its plan. The title scene's copy MUST NOT be a sentence
selected from the content.

#### Scenario: A declared scene count is honoured
- **WHEN** a request declares a scene count
- **THEN** the brief asks for that many items, one per scene

#### Scenario: A multi-scene count opens on a title scene
- **WHEN** a request declares a scene count greater than one
- **THEN** the brief also asks for an opening title scene that names the subject and
  states the take
- **AND** the authored visual carries the declared count plus the title

#### Scenario: A single-scene count has no title scene
- **WHEN** a request declares a scene count of one
- **THEN** the brief asks for no title scene

#### Scenario: No scene count leaves the storyboard to the composer
- **WHEN** a request declares no scene count
- **THEN** the composer plans its own content scenes

#### Scenario: An animated clip introduces its subject
- **WHEN** a request declares no scene count and the type declares `introScene`
- **THEN** the brief asks for an opening title scene that names the subject and states
  the take
- **AND** the content scenes remain the composer's

#### Scenario: A type that is not a sequence gets no title
- **WHEN** a request declares no scene count and the type does not declare
  `introScene` (a tiling loop, an SVG, a still, a deck)
- **THEN** the brief asks for no title scene

#### Scenario: The title is not a body sentence
- **WHEN** the title scene is planned
- **THEN** its line is the subject and the take
- **AND** a line copied from a content scene is a finding

## ADDED Requirements

### Requirement: Every content scene states its meaning on screen

The scene contract SHALL require every content scene to carry one meaning line that states
what the scene shows and what follows from it, placed as the scene's title. The line MUST be
a readable sentence, not a label, a technical designation or a fragment. A scene that shows a
figure, a chart, a diagram, a code block or a structure SHALL state what that thing shows and
the claim it supports; a figure SHALL sit with the claim it supports and a number with the
comparison the content states, never alone. Element labels SHALL remain optional and SHALL
NOT substitute for the meaning line. The line SHALL be the scene's one claim line, not a
second text element; a label, legend, caption or closing line MUST NOT be added beside it.

#### Scenario: A number with no meaning
- **WHEN** a scene shows a figure and no line states what it measures or what follows
- **THEN** the plan review and the still review report it as a finding

#### Scenario: A diagram with no context
- **WHEN** a scene shows shapes or arrows and the meaning line only names the objects
- **THEN** it is a finding, and the fix names the claim the scene must state

#### Scenario: A label is not a meaning line
- **WHEN** a scene's only line is a label ("Kafka", "3x", "before / after")
- **THEN** it is a finding

#### Scenario: Labels only
- **WHEN** a scene carries its labels but no meaning line
- **THEN** it is a finding, whatever its geometry and copy count

#### Scenario: The line is the title
- **WHEN** a scene carries its meaning line
- **THEN** the line is the scene's title
- **AND** no second text element is added to state it again

#### Scenario: A title scene's two lines
- **WHEN** the scene is the opening title
- **THEN** it carries the subject and the take
- **AND** its line may run to twelve words because it carries no labels

### Requirement: The close states the take's outcome

For a clip whose request or plan declares a take and whose content states an outcome, the
closing scene SHALL state the outcome the take leads to in the clip's own terms, and SHALL
print the Source on the same frame as the close rule requires. The close MUST NOT restate the
title, repeat a sentence of the content, or fall back on a generic closer. A clip whose
content states no outcome SHALL print the Source alone.

#### Scenario: The close answers the take
- **WHEN** the content states an outcome for the take
- **THEN** the closing scene states that outcome and the Source together

#### Scenario: The close repeats the title
- **WHEN** the closing line restates the title or the opening
- **THEN** the plan review and the still review report it as a finding

#### Scenario: A generic closer
- **WHEN** the closing line would fit any clip on any subject
- **THEN** it is a finding

#### Scenario: No outcome
- **WHEN** the content states no outcome
- **THEN** the closing frame prints the Source alone

### Requirement: A cold reader reviews the plan and the stills

Before a render is offered, a reader reviewer parameterised by the committed
reader profile SHALL review the chosen plan; after the render it SHALL review the stills.
Its recall pass SHALL see only the artifact — for a sequence plan, the on-screen lines in
play order and the close; for a one-page plan, the page's parts in reading order and its
last line; for a render, the stills — and MUST NOT receive the brief, the post, the
person's feedback, or the plan's subject, question and arc. It SHALL answer in the reader's own words what the
artifact is about, what it now believes, what it would repeat, what it skipped, what it
expected and did not get, and what it read in each still.

Its comparison pass SHALL be given that recall, the intended take, the profile and the
person's requirements, and SHALL be text-only over the recall. It SHALL report what matched
the take, what was missed, which scenes were weak or least worth the time, what the artifact
made the reader believe the content does not say, and what the reader expected and the
content did not state. Its findings SHALL use the review's protocol — a severity, a location,
the quoted evidence and a fix — and a fix MUST keep the content's claims. A recall that
cannot name the subject or the claim SHALL be reported as a severity-1 finding.

The recall and the comparison MUST NOT run in the composer's authoring session, because that
session carries the brief, the post and the earlier turns: they SHALL be isolated calls that
carry no part of the authoring transcript. The correction turn SHALL be the only reader turn
that returns to the authoring session.

The recall and the comparison SHALL be recorded whether the verdict passes or fails. A
reviewer that cannot be reached, or whose answer cannot be read, MUST NOT fail the asset: the
review is recorded as not run or unread rather than as a pass.

An asset authored by the image model SHALL NOT be offered to the reader: it carries no plan
and no sequence, and the raster review remains its review.

#### Scenario: A raster is not a reader subject
- **WHEN** the requested asset is a raster authored by the image model
- **THEN** the raster review judges it
- **AND** no plan or reader recall is required for it

#### Scenario: Clean geometry, no understanding
- **WHEN** every scene passes the geometry and copy checks but the recall cannot state the
  clip's claim
- **THEN** the reader review fails the asset with that gap named

#### Scenario: The title reads as another subject
- **WHEN** the recall names a subject or claim the take does not
- **THEN** the title scene is a finding with the recall as its evidence

#### Scenario: A number is recalled without its meaning
- **WHEN** the recall repeats a figure but cannot say what it measures
- **THEN** that scene is a finding

#### Scenario: The recall is blind
- **WHEN** the recall pass is composed
- **THEN** it carries the artifact and the profile only
- **AND** it runs as an isolated call, not a turn in the composer's session
- **AND** it carries no brief, post, plan intent or person's feedback

#### Scenario: A passing review still records the recall
- **WHEN** the reader review passes
- **THEN** the recall and the comparison are recorded on the asset
- **AND** the approval can show what the reader understood

#### Scenario: The reviewer is unavailable
- **WHEN** the reader call fails or answers something unreadable
- **THEN** the asset is reported as produced
- **AND** the review is recorded as not run or unread, not as a pass

### Requirement: The reader's findings are corrected within their own bound

The reader's findings SHALL be applied by an authoring turn in the same session as the
artifact, and the corrected render SHALL be reviewed again. The reader's loop SHALL be
bounded by its own setting — three turns by default, configurable up to five — separate from
the craft critic's bound. Both critics SHALL read the same render, and a correction turn
SHALL carry the union of their open findings ordered by severity. A finding the reader has
already reported once SHALL NOT spend another turn, and a polish finding SHALL NOT start one.

Reaching the reader's bound SHALL end the loop with the findings recorded, the asset marked
for human review, and the approval naming them. The asset MUST NOT auto-approve with an open
reader finding, and the findings MUST NOT be dropped.

#### Scenario: The reader spends a turn
- **WHEN** the reader reports a fresh finding and its budget allows another turn
- **THEN** a further turn is taken in the same session with the findings as its correction
- **AND** the re-rendered artifact is reviewed by both critics

#### Scenario: Both critics find something
- **WHEN** the craft critic and the reader both report fresh findings on one render
- **THEN** one correction turn carries both sets, ordered by severity

#### Scenario: The reader's budget is reached
- **WHEN** reader findings remain after its last permitted turn
- **THEN** the asset is marked for human review with those findings named
- **AND** no further reader turn is taken

#### Scenario: A repeated finding stalls
- **WHEN** the reader reports the same finding after a correction turn
- **THEN** it is counted, not re-asked
- **AND** it does not spend another turn

#### Scenario: The craft budget is unchanged
- **WHEN** the reader's loop is configured
- **THEN** the craft critic's bound is not changed by it

### Requirement: The approval shows what the reader understood

The asset SHALL carry the reader profile used, the recall, the comparison and the findings
that survived the loop. When the asset is offered for human review, the approval SHALL show
the profile, the recall and the intended take side by side, and SHALL name the loop that
ended with findings open.

#### Scenario: The approval names the recall
- **WHEN** an asset is offered for approval
- **THEN** the approval shows what the reader understood and what the clip meant to say

#### Scenario: The recall is not a score
- **WHEN** the approval presents the reader review
- **THEN** it presents the recall and the comparison
- **AND** it presents no pass mark or percentage

#### Scenario: An unfinished loop is visible
- **WHEN** the reader's bound ended with findings open
- **THEN** the approval names them and the loop that stopped
