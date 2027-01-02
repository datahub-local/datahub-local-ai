# Planning a visual before it is authored

The instruction above says how to answer. This file says what a plan carries, so a
caller can review the storyboard before the turn that builds it.

## The mode

A plan is one of two things, and the instruction above names which this turn is.

- `sequence` - scenes that play one after another. Every scene carries a `transition` into
  the next, and `close` is the last thing on screen. The object below is a sequence.
- `ambient` - one page whose parts move in place. Nothing follows anything, so no
  `transition`, no opening title scene and no closing slide; `close` is the page's last
  line, carrying its Source only when the form has one (`og_image` carries none). `scenes`
  keeps its name and each entry is a **part** of the page,
  written under `part`; a `beat` is read as one. A part is a place on the page, not a step in
  a playback: no part waits for another, and no part is a title card, a numbered slide or a
  closing footer. Each part names how its own content moves - arrows that travel, a graph
  that draws, a mechanism that cycles - not a light or a sheen over a still.

```json
{
  "form": "diagram",
  "take": "the page's claim, one line, at most twelve words",
  "subject": "what the visual is about, in one line",
  "question": "the question the page answers",
  "scenes": [
    {
      "n": 1,
      "part": "what this part of the page is",
      "line": "the words at this part",
      "device": "the shape that carries it",
      "motion": "how its own content moves (arrows travel, a graph draws, a mechanism cycles)"
    }
  ],
  "close": {"line": "the page's last line, naming the subject and the outcome", "source": "who is cited"},
  "arc": "how the page reads from its first line to its close"
}
```

## The object

```json
{
  "form": "diagram",
  "take": "the post's claim, one line, at most twelve words",
  "subject": "what the visual is about, in one line",
  "question": "the question the opening scene asks the viewer",
  "scenes": [
    {
      "n": 1,
      "beat": "what happens in this scene",
      "line": "the words on screen",
      "device": "the visual device that carries the beat",
      "motion": "how the scene enters",
      "transition": "how the next scene follows"
    }
  ],
  "close": {"line": "the sentence the last scene settles on, naming the subject and the outcome", "source": "who is cited"},
  "arc": "one line naming the argument from the question to the close"
}
```

## The fields

- `form` is one of `diagram`, `story`, `data`, `chart`, `code`, `timeline`, `quote`,
  `poster`, `ui`, `manga`, `retro`, `launch`, `tiles`, `sketch`, `og_image` - the vocabulary file
  defines each. Choose it from the brief's argument, not its topic.
- `take` is the claim the plan prints first, in at most twelve words - not the topic, not
  a question, and not the opening question restated.
- `subject` names the company, product, technology or claim the brief is actually about,
  using the name the post uses.
- `question` is what the plan answers, in the viewer's words: the question the first scene
  asks in a sequence, the question the page answers in an ambient plan. It is the reason to
  keep reading, so it must be a question the rest of the plan answers.
- `scenes` is the storyboard in playing order, numbered from 1 - or, in an ambient plan,
  the parts of the page. `beat` (or `part`) is the one thing that happens or sits there;
  `line` is the text that lands it; `device` names the shape carrying it (a labelled node,
  a bar, a terminal line, a panel); `motion` is how it arrives, or how its own content moves in place; and `transition`
  is how the next scene follows, in a sequence only.
- `close` is the last thing on screen - or, in an ambient plan, the page's last line:
  `line` is the conclusion the brief argues for, and `source` is where it comes from, or
  empty when the brief cites nobody or the form forbids a Source (`og_image`).
- `arc` is the plan read as one sentence - the question, the turn, the conclusion - or, in
  an ambient plan, how the page reads from its first line to its close.

## What makes a plan good

- It answers the brief the caller sent, including a form the caller pinned and any
  correction it carried. Do not invent content the brief does not support.
- The opening - the title scene in a sequence, the page's first line in an ambient plan -
  states the post's take, the judgment it argues, before any evidence. An opening that only
  names the subject or asks a question is not an opening.
- A scene, or a part of an ambient page, is one move of the argument: the claim, the
  evidence that makes it unavoidable, the turn it forces. Figures that support a move ride
  inside that move's scene; one scene per figure is a recital of the article, not its
  argument.
- A sequence carries three to five content scenes. A sixth means the argument has not
  been found: merge two beats rather than play them in sequence. An ambient plan has no
  such count: its parts are what the one page needs, each carrying one takeaway.
- On a page, the plan shows what the prose cannot: the mechanism, the shape or the
  comparison. It does not restate a table, a list or the post's verdict as text on the page.
- The close names the subject and settles the post's own point - its conclusion or its
  closing question, in the post's words - attributed to the Source when the form carries one;
  it never trails off. An `og_image` plan is for an article link-preview card, and its
  article-title rule replaces the claim rules above: its `take` and `subject` are the
  caller's article title as supplied (the twelve-word claim limit does not apply, but
  the card's 20-word total includes the title), its only headline is that title, it
  carries at most one supporting line and one small domain line, at most 3 text
  blocks and 20 words in all, and its `close` line is the caller's
  article URL or blog domain with an empty source; no Source, date, footer or chips.
  It is the article's link-preview card only, never its lead, hero or main body picture.
