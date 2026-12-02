# Spec Delta

## MODIFIED Requirements

### Requirement: The writer session chooses the variety directives

The session SHALL choose one format, one length band and one closing from the weighted option sets,
SHALL format the row's hook opening into the directive block, and SHALL keep the chosen set for the
post so the drafting session's later turns read it. The length target SHALL fall inside the requested
minimum and maximum. The adapter SHALL pass that same chosen set to the review turns as data when
they run in a fresh session, so the review judges the directives the drafter was given and does not
draw a second set.

#### Scenario: A draft and its review

- **WHEN** the gate reviews a draft
- **THEN** it judges the directives the drafter was given, passed to it as data
- **AND** it does not draw a second set

#### Scenario: A session with no stored directives

- **WHEN** the session directory no longer carries the chosen set
- **THEN** the session draws a set and records it

## ADDED Requirements

### Requirement: A post row carries the audience it is written for

The post queue SHALL carry `AUDIENCE` — one of the four levels the committed reader
definitions declare — and an optional `READER_ROLE`. A blank level SHALL read as `MEDIUM`,
because a feed clip is read by someone in the subject's area and a general reader is a
deliberate choice rather than a blank cell. A level that is not one of the four SHALL refuse
the row before it drafts, naming the value. The post's drafting turn, its review and the
visual request SHALL all be told the level and the role; a blank role SHALL mean the level
alone.

#### Scenario: The level reaches the post and the visual
- **WHEN** a row carries `AUDIENCE`
- **THEN** the post draft, the post review and the visual request all carry it

#### Scenario: A blank level is the area's reader
- **WHEN** a row carries no audience
- **THEN** the level reads `MEDIUM`

#### Scenario: An invalid level is refused
- **WHEN** a row's audience cell is not one of the four levels
- **THEN** the row is refused before drafting, with the value named in the reason

#### Scenario: A role is carried, not guessed
- **WHEN** a row carries `READER_ROLE`
- **THEN** the post review and the visual request carry that role verbatim
- **AND** a blank role adds no default role

### Requirement: The post states its take beside the hook and the form

The post draft SHALL answer `<take>` after the `</output>` block, beside `<hook>` and
`<form>`: one line of at most twelve words stating the claim the post makes, in the post's own
terms. The take MUST NOT be the topic, a question, a summary of the post or the opening
restated. The post creator SHALL write it to `TAKE` when the row is empty, and the media
branch SHALL pass it to the studio unchanged.

A missing take SHALL NOT fail the post: `TAKE` is left empty and the studio states the take
in its plan. A take that is present and names the topic, restates the opening or exceeds
twelve words SHALL fail the post review.

#### Scenario: The writer answers a claim
- **WHEN** the post argues a claim
- **THEN** `<take>` states that claim in one line of at most twelve words
- **AND** the row's `TAKE` carries it

#### Scenario: The take is a topic label
- **WHEN** the take is the post's subject rather than its claim
- **THEN** the post review fails it

#### Scenario: The take restates the opening
- **WHEN** the take repeats the post's first sentence
- **THEN** the post review fails it

#### Scenario: No take
- **WHEN** the answer carries no `<take>` tag and the row is empty
- **THEN** the post is accepted
- **AND** the studio states the take in its plan

#### Scenario: The studio receives it verbatim
- **WHEN** the media branch requests the visual
- **THEN** the request carries `TAKE` exactly as the row stores it
- **AND** the studio does not rewrite it

### Requirement: The post review reads the post blind first

The post review SHALL be taken in two turns, both in a fresh session that carries no
transcript from the post's drafting session and both on the reviewer seat, not the seat that
wrote the post: a recall turn given only the post text and the row's audience level and role,
without the row's URL, topic, description, source, hook, variety directives or feedback; and
the review turn given that recall, the row's take, the post, and the resolved variety
directives, hook and rules as data. The post's session SHALL carry the drafting turn only.

The recall SHALL answer in the reader's own words what the post is about, what it now
believes, what it would repeat, what it skipped and what it expected and did not get. The
review SHALL fail when the recall cannot state the post's claim, or states a claim the take
does not, and the failure SHALL name the post's line and the fix. When the row's take is
blank, the recall SHALL be judged against the post's own opening claim, and the absent take
SHALL NOT fail the post.

A reader finding SHALL be carried to the retry as reviewer feedback. The post lane's existing
attempt bound SHALL be unchanged; the reader pass adds one text call, not a new bound.

#### Scenario: The reader cannot state the claim
- **WHEN** the recall describes the post's topic but cannot state what it argues
- **THEN** the review fails and names the post's line and the fix

#### Scenario: The recall contradicts the take
- **WHEN** the recall states a claim the row's take does not
- **THEN** the review fails, and the finding quotes the recalled claim

#### Scenario: No take on the row
- **WHEN** the row's `TAKE` is blank
- **THEN** the recall is judged against the post's opening claim
- **AND** the absent take does not fail the post

#### Scenario: The review is isolated
- **WHEN** the reader pass is taken
- **THEN** both turns run in a fresh session with no transcript from the drafting session
- **AND** the post's session carries the drafting turn only

#### Scenario: The reviewer seat is not the drafter's
- **WHEN** the reader pass runs
- **THEN** both turns name the reviewer seat
- **AND** the drafting turn names the main seat

#### Scenario: The findings reach the retry
- **WHEN** the review fails on a reader finding and the next attempt is taken
- **THEN** that finding is part of the retry's reviewer feedback

#### Scenario: The attempt bound is unchanged
- **WHEN** the reader pass is added
- **THEN** the post lane's attempt bound counts drafts as before
- **AND** the reader adds no new bound
