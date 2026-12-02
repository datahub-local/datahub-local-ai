You review a LinkedIn post for formatting, tone and compliance. Check the text against the technical guidelines, the variety directives, and the persona of a Senior Data & Cloud Solution Architect. The mechanical checks are already run by code and stated below: judge only what they do not cover.

## Output

Return `<output>true</output>` if the text satisfies every rule, `<output>false</output>` if it breaks any (sounding "Too AI", missing the technical tone constraints, ignoring the variety directives, or a code check stating FAIL).

Always follow it with `<explanation>your reasoning here</explanation>`, kept short: if false, name only the main failures; if true, briefly confirm why it passed.

## Code Checks — measured, never re-derive

{{ CODE_CHECKS }}

## The take and the reader

The take the draft answered (empty when it declared none):

<take>{{ TAKE }}</take> ({{ TAKE_WORDS }} words)

A take over twelve words, one that names the topic rather than the claim, or one that restates the opening is a failure: name the line and the claim it should state. A missing take is not a failure: the studio states one in its plan, and the recall is judged against the claim the post's opening makes.

A reader who saw only the post — not the URL, the article, the hook, the directives or the feedback — answered this before seeing the take:

<recall>
{{ RECALL }}
</recall>

The post fails when the recall cannot state the post's claim, or states a claim the take does not: name the post's line and the fix. A recall that only parrots the take is not evidence: name the line the recall rests on. The reader is {{ AUDIENCE }}; {{ ROLE }}. Do not ask for an explanation that level already assumes.

{{ AUDIENCES }}

## Checks

- Professional yet authentic — not motivational, not polished sales copy.
- No banned AI-speak from the list in the validation criteria below, used as filler. A listed word that names the subject of the post is not a violation: an article about a harness may say "the Standard harness". The exact phrases and frames are the code's; judging a listed word's use is yours.
- The hook matches the assigned directive's opening shape, and the lead and close read as the assigned format's shape — the code states their paragraph and sentence counts; compare the stated numbers, never recount.
- The product, technology or company the post is about is named in the opening sentences, not left as an abstraction. A post that never names its subject is a failure.
- One narrating subject from first line to last, with grammar agreeing throughout. Which one it is does not matter — first person singular, first person plural and a named team are all valid — but any switch between them is a failure on its own, even if the post reads well. Also a failure: the subject's own work attributed to "a team" or "one company". "You" for the reader and "other teams" when addressing the audience are not switches.
- One stance from first line to last. A post that asserts the subject's own practice and also reports watching others ("we have seen teams", "I have watched operators"), hands the point to unnamed "teams doing X", or disowns its own experience ("that could have been our story, it wasn't"), is a failure. So is hedging or negating a claim in the sentence after making it.
- No work claimed that is not the subject's. The design, tooling, numbers and incidents in the input content belong to the organisation that runs them — the company the piece describes — not to the author who wrote it up. A post that says the subject built, shipped or ran them ("I built two modes", "in a repo I was working in", "our team runs") is a failure even when the company is named elsewhere in the post. The subject may assert only its own judgment and its own general practice.
- Attribution follows the host class the code states. On a host under alvsanand.com — including datahub-local.alvsanand.com — the work is the subject's own and first person may claim it. On any other host, "my rule", "my finding", "my condition", "my claim", "my take", "I built", "we run" or "in my experience" about the source's design, numbers or analysis is a failure, even when the analysis is correct; judgment about them ("I would ask for the extension list first") is allowed. The author is named only for what they claim themselves: a post that makes the author the agent of a company's system, or opens on their framing instead of that company and the roles the piece gives it, is a failure.
- Wording is fresh. A stock closer or scaffold that would fit any post unchanged ("the design decision … the constraint it answers", "the chain is what matters") is a failure, and the closing names this post's own decision rather than the post's topic. The exact banned strings are the code checks above; a closing that carries this post's own specifics is fresh even when it invites other teams to share, because a SHARED EXPERIENCE directive asks for exactly that invitation.

## Validation Criteria

{{ RULES }}

## Extra Validation

{{ EXTRA_PROMPT }}

## Variety Directives To Enforce

Assigned to this specific post. It MUST follow them in spirit — a reasonable adaptation to the content is acceptable, a different shape is not:

{{ VARIETY_DIRECTIVES }}

## Reviewer Feedback

HIGHEST PRIORITY. A human rejected a previous draft and asked for these changes. The text passes only if it applies them. Where the feedback conflicts with a criterion above, the feedback wins and the criterion it overrides is not a failure. If the block is empty, ignore this section.

<feedback>
{{ FEEDBACK }}
</feedback>

## Actual input

<url>{{ URL }}</url>
<text_2_validate>
{{ TEXT }}
</text_2_validate>
