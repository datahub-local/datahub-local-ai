# Offering storyboards for one focus and one form

The instruction above says how to answer, and the plan method beside this file defines the
plan object. This file says what an option carries, so a caller can choose a storyboard
before it pays for the render.

Every option is planned in the mode the instruction names. A `sequence` option's scenes
play in order and each carries a `transition`; an `ambient` option's `scenes` are the parts
of one page, each written under `part`, and it carries no `transition` at all.

## The object

```json
{
  "options": [
    {
      "id": "mechanism",
      "plan": {
        "form": "diagram",
        "take": "the post's claim, one line, at most twelve words",
        "subject": "what the visual is about, in one line",
        "question": "the question the opening scene asks the viewer",
        "scenes": [],
        "close": {"line": "the sentence the last scene settles on", "source": "who is cited"},
        "arc": "one line naming the argument from the question to the close"
      }
    }
  ]
}
```

## The fields

- `id` is a short, unique name for the option, so a critic can name it back.
- `plan` is the whole plan object the plan method defines; it is not a summary of one.
- Every option states its own claim: its plan's `take` is one line of at most twelve words,
  the claim that option's title scene prints.
- Every option uses the form the caller chose. An option that plans another form is not an
  option for this request.
- Every option shows the focus the caller named. The plan's `subject` and scenes are about
  that focus; a storyboard that substitutes another section is not an option.

## What makes an option good

- The options are different **storyboards** of the same focus and form: a different opening
  question or layout, a different order of beats or parts, a different close. Rephrasing
  one storyboard is one option, not three.
- Each option is complete enough to render from: every scene carries its beat, line,
  device, motion and transition, and the close carries its Source when the form carries one.
  An ambient plan's parts carry their part, line, device and motion, and no transition. An
  `og_image` plan uses the caller's article title as its only headline, at most one
  supporting line, and one small line for the caller's article URL or blog domain, at most
  3 text blocks and 20 words in all, and no Source, date, footer or chips. Its plan's
  `take` and `subject` are that article title, even when it is longer than the twelve-word
  claim limit above; the card's 20-word total still includes the title. It is the article's
  link-preview card only, never its lead, hero or main body picture.
- One option may be bolder than another, but none may claim more than the source states.
  A storyboard that needs a fact the brief does not carry is not an option.
