# Proposal

## Why

The post on Genie Migrate for Lakehouse is the evidence. Row 49 carried
`HOOK=NEWS_REACTION`, whose registry default is `visual: {form: "poster", scenes: 0}`, and
the writer's own form answer was never the decision the studio used. Execution 17958
rendered a 6-second, one-card `poster_gif` whose headline was "Review, not rewrite." — a
claim — while the thing the post announced, that the service is GA, and the features that
make the GA worth reading did not fit. The owner rejected it: a poster cannot carry a GA
plus three features, and the form was chosen before the content was read.

The current gate has one plan turn. It picks the form and the storyboard in the same JSON,
one critic judges that single plan, and a failed plan is revised once. There is no stage
where the studio proposes **what kind of thing this is** (poster, story, launch, diagram,
data, timeline) and no stage where it proposes **more than one storyboard** for the chosen
kind. The form is therefore the hook's default, the row's pin or the writer's guess; the
storyboard is the first thing the composer thought of.

## What Changes

- **A form-options stage inside Visual Studio.** When the requested type declares no form
  and the caller does not pin one, the studio asks the composer for 2–3 candidate forms
  from `visual_forms.md`, each with a one-line rationale and a one-line composition sketch.
  A text critic ranks them and names one as the recommendation; a six-hour Slack card
  offers the candidates with the recommendation selected, and the pick — or the
  recommendation when nobody picks — is the form the plan is written for. The options, the
  pick and the timeout are recorded on the asset.
- **A plan-options stage inside Visual Studio.** For the chosen form, the composer returns
  2–3 structured storyboards (the existing plan schema, one option per entry). A text critic
  ranks them and picks one; the chosen plan is the one the authoring turn renders. The
  options and the choice are recorded on the asset.
- **The form options say what to show.** The post lane passes the article markdown as
  `SOURCE` beside the post; each form option carries a `focus` naming the section, feature
  or measurement from the source to show. The card lists each option's focus, and the chosen
  focus is carried to the plan stage, which writes every storyboard to it. The last Genie
  video is the evidence: it told the post's "bottleneck" argument when the owner wanted
  "Your entire migration in one place" and its capabilities, which the studio never saw.
- **The post writer's form becomes a hint, not the decider.** `VISUAL_FORM` from the writer
  is passed to the studio as `SUGGESTED_FORM`; the studio's form stage owns the decision. A
  human edit of the row still pins the form and skips the stage.
- **The studio no longer forces the 6-second poster on an animated post.** The post lane
  requests `animation_linkedin_video` for `POST_MEDIA=ANIMATED`; `poster_gif` remains a
  supported type for an explicit poster request, not the `NEWS_REACTION` default.
- **The article lane gains no new writer step.** Its `svg_wide`, `figure` and other types
  declare a form, so the form stage is skipped; its outline turn already offers three
  shapes. Its visuals still get the plan-options stage, so a declared-form diagram buys
  several storyboards like any other agent asset.

## Capabilities

### Modified Capabilities

- `visual-studio`: the form is selected from options before the plan; each option carries a
  content focus drawn from the article source; a text critic recommends the form and a
  person picks it; the plan is selected from options; the options, choices and fallback are
  recorded on the asset.
- `linkedin-post-publishing`: the visual brief carries the article markdown as `SOURCE`; the
  writer's form answer is a hint; the studio owns the form decision; a row pin still wins;
  an animated post requests the 30-second video type.

## Non-goals

- No new article outline or draft step. The article's outline already offers three shapes
  with section lists; generating three full drafts would triple the writer cost for no
  additional form decision.
- No human card for the plan stage. The form is the one new human decision; the plan critic
  picks the storyboard, and the existing media approval remains the final gate.
- No new visual type. `poster_gif` and `animation_linkedin_video` stay; only which one an
  animated post requests changes.
