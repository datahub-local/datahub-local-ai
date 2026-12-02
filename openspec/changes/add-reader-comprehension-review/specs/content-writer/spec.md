# Spec Delta

## MODIFIED Requirements

### Requirement: The writer adapter owns every article model turn

The article lane's drafting, publish gate, aspect review and improvement edit SHALL each be a
turn of the writer adapter, in one session per entry, except the reader aspect's recall and
comparison, which SHALL run in a fresh session that carries no transcript from the entry's
session. The workflow SHALL send the session id, the
entry's fields, the draft of record and any feedback, findings or objective problem; it SHALL
carry no prompt text, no aspect registry and no model node of its own. The adapter SHALL render
every prompt from files in its image.

The reader aspect's two turns SHALL NOT see the entry's source, brief or earlier feedback
through a transcript; the improvement turn that applies its findings SHALL run in the entry's
session.

A human rejection SHALL re-enter the same writer session as feedback, carrying the draft the
person read, so the feedback always reaches the writer.

The deterministic gates SHALL remain in the workflow: word budget, asset markers and source
ledger fidelity SHALL be counted in code, and a gate SHALL NOT accept a verdict a second copy of
the model's own count.

A turn that cannot answer SHALL be reported rather than silently pass. A gate turn SHALL reject
the draft with its transport failure named, so the retry carries the cause. An aspect turn that
fails SHALL contribute no findings and leave the other aspects running. An edit turn that
returns no article SHALL be reported failed, distinct from nothing to apply.

#### Scenario: A round's turns share one session

- **WHEN** a draft is reviewed, a non-reader aspect runs, or an edit is applied
- **THEN** each turn names the same session id as the draft
- **AND** the adapter renders the turn's prompt from its own files

#### Scenario: The reader recall is isolated

- **WHEN** the reader aspect runs
- **THEN** its recall and comparison run in a fresh session
- **AND** that session carries no transcript from the draft's session
- **AND** both turns ride the reviewer seat
- **AND** the improvement turn that applies the findings names the draft's session

#### Scenario: A human rejection reaches the writer

- **WHEN** a person answers the review with feedback
- **THEN** the non-reader aspect turns and the edit turn run in the draft's session with that
  feedback
- **AND** the edit carries the draft the person was reading

#### Scenario: A gate turn that cannot answer is a rejection with its reason

- **WHEN** the review request fails or answers no verdict
- **THEN** the drafting loop retries with the failure named in the explanation
- **AND** the run does not end on the failed reviewer

#### Scenario: An edit turn that cannot answer is failed, not empty

- **WHEN** the edit request fails or returns no article
- **THEN** the outcome is reported failed with the reason
- **AND** the gate-passed draft is used and named to the reviewer

#### Scenario: The article workflows carry no model node

- **WHEN** either article workflow is exported
- **THEN** it contains no language-model node and no model credential
- **AND** the only model calls leave it as HTTP requests to the writer adapter

#### Scenario: The prompts exist once

- **WHEN** the gate, aspect or improvement prompt is rendered
- **THEN** it is read from the adapter image
- **AND** no copy exists under `agents/n8n/`

## ADDED Requirements

### Requirement: A reader reviews the draft before it is improved

The aspect registry SHALL carry a `reader` aspect. The aspect lane SHALL take it in two
turns, both in a fresh session that carries no transcript from the draft's session and both
on the reviewer seat rather than the seat that drafted: a recall
turn given the draft's title and body and the row's audience level, without the entry's topic,
description, source link or feedback; and a comparison turn given that recall, the entry's
brief and the draft's own title.

The recall SHALL answer in the reader's own words what the draft is about, what it now
believes, what it would repeat, what it skipped, what it expected and did not get, and which
sections it read that way.

The comparison SHALL return findings in the aspect protocol: what the draft made the reader
believe, where that differs from the entry's point, which sections were weak or least worth
the reader's time, what the reader expected and the draft did not state, and the fix for each.
A fix MUST keep the draft's facts and the person's requirements, and an explanation the
declared audience level assumes SHALL NOT be reported as missing.

The improvement turn SHALL apply the findings, and the reader aspect SHALL be re-run after
the improvement, bounded at three improvement turns. A finding reported again after an
improvement SHALL NOT spend another turn. Findings that survive the bound SHALL be recorded
on the draft and named when it is presented for human review; they MUST NOT be dropped.

The automatic article lane SHALL keep its single authoring turn. The reader aspect SHALL run
in the aspect lane and the audit, not in the automatic path.

#### Scenario: The reader misses the point
- **WHEN** the recall states a conclusion the draft does not argue
- **THEN** the comparison reports it as a finding naming the section and the fix

#### Scenario: A section carries nothing
- **WHEN** the reader skips a section or cannot say what it added
- **THEN** that section is a finding

#### Scenario: The reader wants what the piece did not say
- **WHEN** the recall states a question the draft never answers
- **THEN** the comparison reports it, unless the brief deliberately leaves it out

#### Scenario: The recall is blind
- **WHEN** the recall turn is composed
- **THEN** it carries the draft and the level only
- **AND** it runs in a fresh session with no entry transcript
- **AND** it carries no topic, description, source link or feedback

#### Scenario: The reviewer seat is not the drafter's
- **WHEN** the reader aspect runs
- **THEN** both turns ride the reviewer seat
- **AND** the draft rode the main seat

#### Scenario: A level's assumed term is not missing
- **WHEN** an `ADVANCED` reader does not need a term explained
- **THEN** the comparison does not report the missing explanation as a gap

#### Scenario: The bound is reached
- **WHEN** the reader's findings remain after the last permitted improvement
- **THEN** they are recorded on the draft and named at human review

#### Scenario: The automatic lane is unchanged
- **WHEN** the automatic article lane drafts
- **THEN** it takes its one authoring turn
- **AND** no reader aspect turn is added to that path

### Requirement: A role is an angle on a level

The one committed audience definitions file SHALL also name the optional reader roles. A role
SHALL be an angle on a level — a data engineer, a platform SRE, an analytics lead — and SHALL
NOT change what the level assumes. A profile is a level plus an optional role; a blank role is
the level alone, and a role without a level SHALL NOT be a profile. The writer's aspect and the
studio's reader review SHALL read the same file and SHALL NOT restate its definitions.

#### Scenario: A role narrows the angle
- **WHEN** a profile is `MEDIUM` with the role `data engineer`
- **THEN** the reviewer takes that angle
- **AND** a `MEDIUM` term is still assumed known

#### Scenario: A role is not a level
- **WHEN** a request names a role and no level
- **THEN** the level is the declared default
- **AND** the role is not read as a level

#### Scenario: One file
- **WHEN** the reader aspect or the studio's reader review is composed
- **THEN** both read the same committed definitions
- **AND** neither carries a second copy of what a level knows
