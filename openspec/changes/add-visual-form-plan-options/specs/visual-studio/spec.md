# Spec Delta

## MODIFIED Requirements

### Requirement: The request may force the form

The system SHALL let a request pin the form of an authored visual with `FORCE`. A forced
form MUST be honoured or reported, never silently replaced. When `FORCE` is `auto` and the
type declares no form, the form SHALL be chosen by the studio's form stage: the composer
proposes two or three candidates, a text critic recommends one, and the run offers the
choice in a Slack card with a six-hour deadline; the recommendation is used when nobody
picks. `FORCE` SHALL accept `sketch`, which asks for a hand-drawn diagram whose strokes
draw themselves on.

#### Scenario: A forced form is honoured
- **WHEN** a request sets `FORCE=diagram`
- **THEN** the authored asset is a diagram

#### Scenario: Auto lets the agent choose
- **WHEN** a request sets `FORCE=auto` and the type declares no form
- **THEN** the form stage chooses among the content's candidate forms
- **AND** the chosen form is the one the plan is written for

#### Scenario: A sketch is honoured
- **WHEN** a request sets `FORCE=sketch`
- **THEN** the authored asset is a hand-drawn diagram whose strokes draw themselves on
- **AND** it keeps the brand's palette and typeface, roughening geometry rather than
  introducing a sketch typeface

### Requirement: A visual is authored by one agent

For an `animation`, `animation_linkedin` or `deck` type the system SHALL produce the
asset by having the composer agent author a composition from the request's content and
render it, without a typed content spec and without a template or layout the workflow
selects. The workflow MUST NOT send the agent a form to fill; it sends the content and,
once the form is chosen, the form, the style, the output budget and the shared motion
rules.

#### Scenario: An animation is authored, not templated
- **WHEN** an `animation` asset is requested
- **THEN** the composer agent authors the composition
- **AND** the workflow performed no markup generation of its own

#### Scenario: The agent plans before it builds
- **WHEN** the composer authors an asset
- **THEN** a storyboard is stated and chosen before the authoring turn
- **AND** the chosen storyboard is recorded with the run

#### Scenario: The brief carries the motion rules
- **WHEN** the composer authors any asset
- **THEN** the brief carries the shared motion rules
- **AND** the workflow did not restate them in its own logic

### Requirement: The form vocabulary is one file

The system SHALL define its visual forms, and what each one asks the composer to
build, in a single committed vocabulary. The composer's brief SHALL carry it; the post
writer's form suggestion and the studio's form stage SHALL read the same vocabulary. A
workflow MUST NOT restate the definitions in its own logic, and the `FORCE` enum SHALL
name exactly the vocabulary's forms plus `auto`.

#### Scenario: A forced form arrives with its definition
- **WHEN** a request pins a form with `FORCE`
- **THEN** the brief names that form and carries the vocabulary that defines it
- **AND** the definition is the one committed copy, not restated by the workflow

#### Scenario: The judge overrides with a defined form
- **WHEN** the post writer suggests a form, or the form stage proposes one
- **THEN** it is an id from the vocabulary the brief carries
- **AND** the chosen form is one the studio accepts

#### Scenario: The enum and the vocabulary agree
- **WHEN** the `FORCE` enum is declared
- **THEN** it is the vocabulary's forms plus `auto`
- **AND** a form the vocabulary does not define is rejected

### Requirement: A type may pin the form it means

A visual artifact type SHALL be able to declare the form it means, from the shared
vocabulary, and a declared form MUST be one the vocabulary defines. When a type declares
one, the studio SHALL honour it ahead of the caller's `FORCE`, because choosing the type
is choosing its shape. A type that declares no form SHALL take the caller's `FORCE`; when
neither is set, the form stage SHALL choose. The workflow MUST NOT restate the form's
definition in its own logic: the brief carries the committed vocabulary.

#### Scenario: A type's form is honoured

- **WHEN** a type declares a form and a request pins another
- **THEN** the authored asset takes the type's form
- **AND** the request's pin is not silently substituted for it

#### Scenario: A type without a form takes the request's

- **WHEN** a type declares no form
- **THEN** the request's `FORCE` applies
- **AND** with `FORCE=auto` the form stage chooses the form

#### Scenario: An undefined form is caught before the composer

- **WHEN** a type declares a form the vocabulary does not define
- **THEN** the offline registry check fails, naming the type and the value
- **AND** the composer is never handed prose the vocabulary does not carry

## ADDED Requirements

### Requirement: The form is selected from options before the plan

For an agent-authored type that declares no form, and when the caller does not pin a form,
the studio SHALL ask the composer for two or three candidate forms from `visual_forms.md`
before it asks for a storyboard. Each option SHALL carry an id, the form id, a `focus`
naming the section, feature or measurement from the article source to show, one line on why
that focus needs that shape, and one line on the composition. A text critic SHALL rank the
options and name one as the recommendation. The run SHALL post a Slack card naming the
options and their focuses with the recommendation selected as the default, and SHALL wait
up to six hours for a person to pick; a submitted pick SHALL win, and with no pick the
recommendation SHALL be used, so an unattended lane never blocks. The chosen form, focus,
options, whether a person picked and whether the choice fell back SHALL be recorded on the
asset.

#### Scenario: An announcement with features
- **WHEN** the post announces a service's general availability and lists its features, and the type declares no form
- **THEN** the form options include the shapes that can carry an announcement and its feature set, and the critic recommends the one that does
- **AND** the plan stage receives the chosen form

#### Scenario: The options differ in what they show
- **WHEN** the article carries a capability section and a benchmark section, and the post announces the release
- **THEN** the form options name different parts of the source to show, not three shapes of one part
- **AND** the chosen focus is carried to the plan stage

#### Scenario: A person picks the form
- **WHEN** the Slack card offers two or three forms and a person picks one
- **THEN** the picked form is the one the plan stage receives
- **AND** the asset records the pick

#### Scenario: Nobody picks
- **WHEN** the Slack card expires unanswered
- **THEN** the critic's recommendation is used
- **AND** the asset records the timeout and the run does not block

#### Scenario: The type or a human already chose the form
- **WHEN** the type declares a form, or the caller pins one
- **THEN** the form stage is skipped and the declared or pinned form is used

#### Scenario: No option can be decided
- **WHEN** the composer returns no valid option
- **THEN** the single-plan path runs
- **AND** the asset records the fallback and the approval names it

### Requirement: The article source reaches the studio

The post lane SHALL pass the article's markdown to the studio as `SOURCE` beside the post
text, and the studio SHALL carry it in the brief the form, plan and authoring turns read.
The form options SHALL draw their focuses from it; the plan stage SHALL write to the chosen
focus. A visual whose brief carries only the post cannot show a section the post
summarizes.

#### Scenario: A section the post summarizes
- **WHEN** the post announces a release and summarizes the article's capability section
- **THEN** the studio's brief carries the article markdown as `SOURCE`
- **AND** the form options can name that capability section as a focus

### Requirement: The plan is selected from options

For the chosen form, the studio SHALL ask the composer for two or three structured plans.
Each option SHALL be a valid plan for that form, with the plan's subject, question, scenes,
close and arc. A text critic SHALL rank the options against the post, the content and the
person's requirements, and name one. The chosen plan SHALL be the one the authoring turn
renders. The options, the chosen option and whether the choice fell back SHALL be recorded
on the asset.

#### Scenario: A stronger storyboard is not the first one
- **WHEN** the composer returns three plans and the first has a missing beat the second carries
- **THEN** the critic names the second and the authoring turn uses it

#### Scenario: A declared form still gets storyboards
- **WHEN** the type declares a form or the caller pins one
- **THEN** the form stage is skipped
- **AND** the plan-options stage still offers two or three storyboards for that form

#### Scenario: The stage cannot decide
- **WHEN** the composer answer is unreadable, the critic names no valid option, or every option is invalid
- **THEN** the first valid option is used
- **AND** the asset records the fallback and the media approval names it

### Requirement: A selected plan is approved for authoring

A plan chosen by the plan-options critic SHALL count as approved. The single-plan revision
loop SHALL NOT run for it, and the authoring turn SHALL receive the chosen plan and its
form.

#### Scenario: The chosen plan is authored
- **WHEN** the critic names a valid plan option
- **THEN** `PLAN_APPROVED` is true, the plan and form are on the brief, and the render starts

### Requirement: A retry keeps the chosen form and focus

A retry of a rejected asset SHALL reuse that asset's chosen form and content focus and SHALL
NOT run the form stage, unless the retry asks for new options. The retry card SHALL offer
that choice, with keeping as the default. A kept form SHALL arrive as the request's `FORCE`
and a kept focus as `CONTENT_FOCUS`, so the plan stage writes to the same focus; a retry
that asks for new options SHALL clear both so the form stage runs. A first authoring turn
SHALL send neither and keep the existing behaviour.

#### Scenario: A retry keeps the shape
- **WHEN** a rejected asset is retried without asking for a new form
- **THEN** the form stage does not run
- **AND** the composer authors the same form and focus with the person's correction

#### Scenario: A retry asks for a new form
- **WHEN** the retry card's Form answer asks for new options
- **THEN** the form stage runs and offers new forms and focuses

#### Scenario: A first authoring turn
- **WHEN** an asset is authored for the first time
- **THEN** no retry pin is sent and the form stage is unchanged
