# Planning a visual before it is authored

The instruction above says how to answer. This file says what a plan carries, so a
caller can review the storyboard before the turn that builds it.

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
  `poster`, `ui`, `manga`, `retro`, `launch`, `tiles`, `sketch` - the vocabulary file
  defines each. Choose it from the brief's argument, not its topic.
- `take` is the claim the title scene will print, in at most twelve words - not the topic,
  not a question, and not the opening question restated.
- `subject` names the company, product, technology or claim the brief is actually about,
  using the name the post uses.
- `question` is what the first scene asks, in the viewer's words. It is the reason to
  keep watching, so it must be a question the rest of the plan answers.
- `scenes` is the storyboard in playing order, numbered from 1. `beat` is the one thing
  that happens; `line` is the text that lands it; `device` names the shape carrying it
  (a labelled node, a bar, a terminal line, a panel); `motion` is how it arrives; and
  `transition` is how the next scene follows.
- `close` is the last thing on screen: `line` is the conclusion the brief argues for,
  and `source` is where it comes from, or empty when the brief cites nobody.
- `arc` is the plan read as one sentence - the question, the turn, the conclusion.

## What makes a plan good

- It answers the brief the caller sent, including a form the caller pinned and any
  correction it carried. Do not invent content the brief does not support.
- The opening states the post's take - the judgment it argues - before any evidence.
  A title that only names the subject or asks a question is not an opening.
- A scene is one move of the argument: the claim, the evidence that makes it
  unavoidable, the turn it forces. Figures that support a move ride inside that
  move's scene; one scene per figure is a recital of the article, not its argument.
- A video carries three to five content scenes. A sixth means the argument has not
  been found: merge two beats rather than play them in sequence.
- The close names the subject and settles the post's own point - its conclusion or its
  closing question, in the post's words - attributed to the Source; it never trails off.
