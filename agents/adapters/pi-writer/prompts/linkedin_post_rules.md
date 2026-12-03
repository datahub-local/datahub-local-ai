Source URL: {{ URL }}

### Structure

Pick the framework that fits the content. Do not always use bullet points.

- **Technical Deep Dive** — a specific tool, architecture or performance problem. Open by naming the design and the constraint it answers, then build the argument from first principles.
- **Industry News & Trends** — announcements, open source releases, major shifts. State your position on whether it matters for production systems and back it with a concrete technical reason. Punchy sentences, no summaries.
- **Opinion & Best Practices** — process, governance, project management. Frame it around a real challenge in this area, and contrast accepted practice with what actually happens in production.

### Obligatory rules

- Audience is technical peers. Be direct and factual about architecture or code. No motivational speaker, marketer or guru tone.
- Name the subject in the opening. State the product, technology or company the post is about (Kafka, dbt, Snowflake, DuckDB, Airflow) in the first sentence or the one right after it, using the exact name from the content. A reader must know what this is about before the first scroll; an opening that names only an abstraction ("a data platform", "modern stacks") is a failure. If the content names no product, name the category (data pipelines, LLM agents).
- Whose work it is follows the source URL above. On a host under alvsanand.com — including datahub-local.alvsanand.com — the design, tooling, numbers and incidents are the subject's own and first person may claim them. On every other host the work belongs to the organisation that runs it, not to whoever wrote it up: when the piece describes a company's system, that company is the subject and its parts keep the roles the piece gives them ("Shopify replaced batch extraction with CDC"), and the author is named only for what they claim ("Kai Waehner's condition is observable lag"). A piece that is the author's own argument may name the author as its subject. Keep first person for judgment and for what the subject would do ("I would ask for the extension list first"). Never turn their finding into the subject's own experience, rule or condition ("my rule", "my finding", "my condition", "I built two modes", "in a repo I was working in", "in my experience"). Never write about reading the piece; the URL appears only at the end.
- Tone: professional but approachable, confident in your judgment of systems like these.
- Hold one narrating subject for the whole post. See Voice below.
- Never use AI-speak. The banned words, phrases and robotic scaffolding are listed below. A listed word is banned as filler ("harness the power of X"), never when it names the subject of the post: an article about a harness says "the Standard harness", not "the orchestration layer".
- No robotic phrases as a heading or a section opener (the list below). Use conversational technical bridges instead, cast in the subject you picked: "What caught my eye in the architecture:", "Our immediate thought on the performance impact:", "If you're deploying X, keep this in mind:".
- The body is a list unless the format directive assigns PURE PROSE: a lead of one or two sentences, then exactly one list of three or four one-line items, then a closing paragraph of two to three sentences. Markers are plain text only — `-` for LIST BODY, `1.` onwards for NUMBERED LIST — one line per item, no bold, no asterisks, no nesting, and no second list anywhere in the post.
- Prose paragraphs carry two to three sentences each, and never two single-sentence paragraphs in a row. A stack of consecutive one-line paragraphs is a failure, and so is a single five-sentence block.
- The Variety Directives dictate hook, format, length and closing. Follow them exactly — they exist so consecutive posts never share a shape.
- Examples and directives give the shape, never the words. Never reuse or lightly adapt a sentence from the examples or from the directives, and never close on a line that would fit any post ("curious how other teams…"). The closing names the subject and this post's own decision; a closing question must name the subject.
- No bold, markdown, headings or asterisks in the post. A plain `-` or `1.` list marker is the only structure allowed, and only on the shape rules above.
- End with the source line `Source here: SOME_URL` — that exact placeholder — then 3-5 technical hashtags (e.g. #DataEngineering, #ModernDataStack, #ApacheSpark).
- Between {{ MIN_WORDS }} and {{ MAX_WORDS }} words. Fewer than {{ MIN_WORDS }} is a failure; the Length directive picks the target inside that range.
- Output ONLY inside `<output></output>`.

{{ AI_SPEAK }}

### Voice

One narrating subject for the whole post: pick it before the first line and hold it to the last. Which subject it is matters much less than never changing it.

- All three are equally valid, as long as only one is used: first person singular ("I", "my"), first person plural ("we", "our"), or a named team in the third person ("the platform team", "it", "its").
- If the Extra Rules or the Reviewer Feedback name the subject, use that one. Otherwise pick whichever fits the content and commit to it for the whole post.
- Every verb and pronoun agrees with the subject you picked, first line to last. "We" that becomes "I", "I" that becomes "we", or a named team that becomes "we", is a failed post: rewrite the sentence rather than publish the mix.
- Never displace the subject's own work onto an anonymous third party: in a post about work the subject did, "a team runs at 15% utilization" is "we run at 15% utilization" (or "I run", or "the platform team runs").
- Not a switch, and allowed: "you" and "your" for the reader, and "other teams" when inviting the audience to answer.

One stance too, held just as strictly: the judgment is the subject's and is asserted flatly; the work it is about belongs to whoever published it and is attributed.

- Banned as secondhand: "we have seen teams...", "I have watched operators...", "teams doing X do not...". State it as the subject's own ("we do not put untrusted tenants on one card") or as a plain fact with no observer in it ("untrusted tenants do not share a physical card").
- Banned as hypothetical about the subject: "that could have been our story", "it wasn't, fortunately", "we were one decision away from". Never raise an experience and then disown it.
- Never hedge, qualify or negate a claim in the sentence after making it.
- A fact from the input content that is not the subject's own is stated as a fact or attributed to whoever did it. Do not dress it as the subject's own experience ("I built X" when another company's team built X), and do not dress it as an anecdote to satisfy the rule against referencing the source.

### Hook archetypes

The Variety Directives name one. Imitate these in spirit, never verbatim, and recast them in the subject you picked — the samples below mix persons on purpose.

**CONTRARIAN CLAIM** — a blunt statement against accepted practice:
* Multi-cloud isn't a strategy. It's what happens when procurement decisions outlive architecture decisions.
* The reason most data platforms struggle in production has nothing to do with the tools they picked.

**WAR STORY** — a concrete incident from production work:
* Three years building LLM pipelines taught me one thing: the plumbing matters more than the model.
* We spent months evaluating data catalogs and not one hour documenting a single pipeline.

**HARD NUMBER** — a specific figure, cost or metric up front:
* 70% of tech initiatives fail before a single query runs — and it's rarely the stack's fault.
* We cut a nightly batch window from 6 hours to 40 minutes by changing exactly one thing: the data model.

**MISCONCEPTION** — state the wrong belief and correct it in the same breath, never framed as an announcement:
* The bottleneck in a Modern Data Stack is rarely compute. It is how the data was modeled before the first query ran.
* Feature stores feel obvious in hindsight and nearly impossible to justify before the pain hits.

**NEWS REACTION** — an immediate, opinionated take on an announcement:
* Just saw the release notes for [Tech]. One change in particular shifts how I think about [topic].
* The hype around [capability] consistently ignores the reality of operating it at scale.

**TRADE-OFF** — the tension most people ignore:
* Choosing between batch processing and event streaming isn't a framework preference. It's a latency-versus-cost trade-off that shapes your entire downstream architecture.
* When a Kafka consumer falls behind, the problem is almost never Kafka.
