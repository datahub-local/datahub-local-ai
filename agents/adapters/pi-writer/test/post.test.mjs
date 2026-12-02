import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { chooseDirectives, parsePostHook, applyChosenHook, renderHookList, parsePostForm, parsePostTake, renderFormList, postWordCount, postSentences, postStructure, postDirectiveKeys, postCodeChecks, renderPostCodeChecks, attributionHostFact } from "../session-lib.mjs";

const variety = await readFile(fileURLToPath(new URL("../prompts/linkedin_variety.md", import.meta.url)), "utf8");

const draw = (random, extra = {}) =>
  chooseDirectives({ variety, minWords: 150, maxWords: 300, random, ...extra });

test("a zero draw takes the first weighted option and puts the length inside the range", () => {
  const chosen = draw(() => 0);
  assert.match(chosen.directives, /LIST BODY: a two-sentence lead/);
  assert.match(chosen.directives, /MEDIUM: aim for about 225 words, never fewer than 150 and never more than 300/);
  assert.match(chosen.directives, /DIRECT QUESTION/);
});

test("the draw reads the weights as duplication, not as a percentage", () => {
  // format carries 3 | LIST BODY, 1 | PURE PROSE, 1 | NUMBERED LIST: the first three slots
  // are the same option, 0.7 is the prose slot and 0.9 the numbered list. A plain average
  // of three would put 0.7 inside the list slots and quietly change the distribution.
  assert.match(draw(() => 0.2).directives, /LIST BODY/);
  assert.match(draw(() => 0.7).directives, /PURE PROSE/);
  assert.match(draw(() => 0.9).directives, /NUMBERED LIST/);
});

test("the hook opening is the row's decision, and a row without one leaves the shape to the writer", () => {
  const withHook = draw(() => 0, { hook: "trade_off", hookOpening: "open by framing the trade-off" });
  assert.match(withHook.directives, /- Hook — TRADE_OFF: open by framing the trade-off\./);

  const without = draw(() => 0, { hook: "", hookOpening: "" });
  assert.match(without.directives, /- Hook — the opening shape that best fits the content\./);
});

test("the length target never falls below the requested minimum", () => {
  // The old Code node's comment records the failure this prevents: a share of the maximum
  // can land under the minimum, and the directives are mandatory, so the model writes short.
  // The target is an offset from the minimum, so every band lands inside the range.
  const shortest = draw(() => 0, { minWords: 180, maxWords: 200 });
  assert.match(shortest.directives, /aim for about 190 words, never fewer than 180/);
  for (const random of [0, 0.35, 0.7]) {
    const chosen = draw(() => random, { minWords: 180, maxWords: 300 });
    const target = Number(/aim for about (\d+) words/.exec(chosen.directives)[1]);
    assert.ok(target >= 180 && target <= 300, `${target} is outside 180..300`);
  }
});

test("a missing option set fails by name rather than drawing an empty directive", () => {
  assert.throws(
    () => chooseDirectives({ variety: "## format\n\n2 | | PURE PROSE\n", minWords: 150, maxWords: 200 }),
    /carries no length options/
  );
});

const hooks = [
  { id: "TRADE_OFF", when: "PROBE_WHEN_TRADE", opening: "PROBE_OPEN_TRADE" },
  { id: "CONTRARIAN", when: "PROBE_WHEN_CONTRA", opening: "PROBE_OPEN_CONTRA" },
];

test("the eligibility list carries each hook's when and opening, one line each", () => {
  assert.equal(
    renderHookList(hooks),
    "- TRADE_OFF — when: PROBE_WHEN_TRADE; open: PROBE_OPEN_TRADE\n" +
      "- CONTRARIAN — when: PROBE_WHEN_CONTRA; open: PROBE_OPEN_CONTRA"
  );
  assert.equal(renderHookList(undefined), "");
  assert.equal(renderHookList([{ when: "no id" }]), "");
});

test("a hook-less answer's tag is the choice, and an id off the list fails by name", () => {
  const chosen = parsePostHook("post body\n<hook> contrarian </hook>", { hooks });
  assert.deepEqual(chosen, { hook: "CONTRARIAN", opening: "PROBE_OPEN_CONTRA", error: "" });

  const missing = parsePostHook("post body", { hooks });
  assert.equal(missing.hook, "");
  assert.match(missing.error, /carries no <hook> tag although the brief offered 2/);

  const unknown = parsePostHook("<output>body</output><hook>WAR_STORY</hook>", { hooks });
  assert.match(unknown.error, /<hook>WAR_STORY<\/hook>, which the brief's hook list does not carry/);
});

test("an assigned hook needs no tag, and an empty list offers nothing to fail on", () => {
  assert.deepEqual(parsePostHook("post body", { hooks, assigned: "trade_off" }), {
    hook: "TRADE_OFF",
    opening: "",
    error: "",
  });
  assert.deepEqual(parsePostHook("post body", { hooks: [] }), { hook: "", opening: "", error: "" });
});

test("the form tag is the hint; a missing or off-list tag leaves it empty", () => {
  const forms = ["story", "diagram", "chart"];
  const chosen = parsePostForm("<output>body</output>\n<form>Diagram</form>", { forms });
  assert.deepEqual(chosen, { form: "diagram", error: "" });
  // The id is a tag, not an enum the model must case: a different case is the same form.
  assert.deepEqual(parsePostForm("<form>STORY</form>", { forms }), { form: "story", error: "" });

  // The form is a hint: a missing tag is no suggestion, not a failed post.
  assert.deepEqual(parsePostForm("post body", { forms }), { form: "", error: "" });

  // An id off the list is also no hint; the studio's form stage decides.
  assert.deepEqual(parsePostForm("<output>body</output><form>poster</form>", { forms }), { form: "", error: "" });
});

test("an assigned form needs no tag, and an empty list offers nothing to fail on", () => {
  const forms = ["story", "diagram", "chart"];
  assert.deepEqual(parsePostForm("post body", { forms, assigned: "Chart" }), { form: "chart", error: "" });
  assert.deepEqual(parsePostForm("post body", { forms: [] }), { form: "", error: "" });
});

test("the take is the tag beside the hook and the form, its whitespace collapsed", () => {
  const parsed = parsePostTake("<output>body</output>\n<take>  One   claim\n  over two lines. </take>");
  assert.deepEqual(parsed, { take: "One claim over two lines.", words: 5 });
});

test("a missing take tag is allowed, and an empty tag counts zero", () => {
  // The studio states the take in its plan when the row carries none; an absent tag is not
  // a failed post.
  assert.deepEqual(parsePostTake("<output>body</output><hook>TRADE_OFF</hook>"), { take: "", words: 0 });
  assert.deepEqual(parsePostTake(""), { take: "", words: 0 });
  assert.deepEqual(parsePostTake("<take>\n </take>"), { take: "", words: 0 });
});

test("an over-long take is returned with its count, for the review to fail", () => {
  // The review judges the line and its shape; the parse never drops a line it cannot judge.
  const line = "one two three four five six seven eight nine ten eleven twelve thirteen";
  assert.deepEqual(parsePostTake(`<take>${line}</take>`), { take: line, words: 13 });
});

test("the form list carries one id per line and omits blanks", () => {
  assert.equal(renderFormList(["story", "", " diagram "]), "- story\n- diagram");
  assert.equal(renderFormList(["story", null, {}]), "- story");
  assert.equal(renderFormList(undefined), "");
});

test("the chosen hook rewrites the stored directive and its id, so the gate judges that shape", () => {
  const drawn = draw(() => 0);
  assert.equal(drawn.hook_id, "");
  const chosen = applyChosenHook(drawn, { hook: "contrarian", hookOpening: "open with a blunt statement" });
  assert.equal(chosen.hook_id, "CONTRARIAN");
  assert.match(chosen.directives, /- Hook — CONTRARIAN: open with a blunt statement\./);
  // The other three directives are the drawn ones, untouched.
  assert.match(chosen.directives, /- Format — LIST BODY: a two-sentence lead/);
  assert.match(chosen.directives, /- Closing — DIRECT QUESTION/);
});

test("the post body count is the server's, with tags, the source line and hashtags removed", () => {
  const answer = "<output>\nOne two three four.\n\nSource here: SOME_URL\n\n#DataEngineering #dbt\n</output>\n<hook>TRADE_OFF</hook>\n<form>diagram</form>";
  // The gate is given this number; it must be the prose, never the tags or the source line.
  assert.equal(postWordCount(answer), 4);
  assert.equal(postWordCount("One two.\n\nSource here: SOME_URL\n\n#a #b #c"), 2);
  assert.equal(postWordCount(""), 0);
});

test("the sentence count survives abbreviations, initials and decimals", () => {
  assert.equal(postSentences("One two. Three four! Five?"), 3);
  assert.equal(postSentences("Use e.g. Trino for this. Then DuckDB i.e. the file engine."), 2);
  assert.equal(postSentences("S. Veera shipped it. It ran."), 2);
  assert.equal(postSentences("Latency fell to 1.5 ms per query."), 1);
  assert.equal(postSentences("no punctuation at all"), 1);
  assert.equal(postSentences(""), 0);
});

const LIST_BODY_POST = [
  "A two-sentence lead. Second lead sentence.",
  "",
  "- item one",
  "- item two",
  "- item three",
  "",
  "A two-sentence close. Second close sentence.",
  "",
  "Source here: SOME_URL",
  "",
  "#TagOne #TagTwo #TagThree",
].join("\n");

test("the structure reads paragraphs, lists and the fixed tail", () => {
  const s = postStructure(`<output>\n${LIST_BODY_POST}\n</output>`);
  assert.equal(s.lists.length, 1);
  assert.equal(s.lists[0].items, 3);
  assert.deepEqual(s.lists[0].markers, ["-"]);
  assert.equal(s.lead.length, 1);
  assert.equal(s.lead[0].sentences, 2);
  assert.equal(s.close.length, 1);
  assert.equal(s.close[0].sentences, 2);
  assert.equal(s.sourcePlaceholder, true);
  assert.equal(s.hashtags.length, 3);
  assert.equal(s.asterisks, 0);
  assert.equal(s.lastSentence, "Second close sentence.");
});

test("the directive keys come from the drawn object or from a re-seeded directives block", () => {
  const drawn = draw(() => 0);
  assert.deepEqual(postDirectiveKeys(drawn), { format: "LIST BODY", closing: "DIRECT QUESTION", hook: "", length: "MEDIUM", lengthTarget: 225 });
  // A seeded session carries only the directives text; the keys are read off its lines.
  const seeded = { hook_id: "NEWS_REACTION", directives: drawn.directives };
  assert.deepEqual(postDirectiveKeys(seeded), { format: "LIST BODY", closing: "DIRECT QUESTION", hook: "NEWS_REACTION", length: "MEDIUM", lengthTarget: 225 });
});

test("a compliant LIST BODY post passes every unconditional check", () => {
  const checks = postCodeChecks({
    text: LIST_BODY_POST, wordCount: postWordCount(LIST_BODY_POST), minWords: 5, maxWords: 60,
    format: "LIST BODY", closing: "SHARED EXPERIENCE", length: "MEDIUM", lengthTarget: 30, url: "https://openrouter.ai/blog/x",
  });
  assert.deepEqual(checks.violations, []);
  const block = renderPostCodeChecks(checks);
  assert.match(block, /Format: LIST BODY assigned\. Measured — one list of 3 items marked "-"/);
  assert.match(block, /the hard range is 5 to 60\. PASS\. The length directive is MEDIUM, whose target of about 30 words is an aim inside that range, not a second bound\./);
  assert.match(block, /No unconditional check fails\./);
  assert.match(block, /openrouter\.ai is not under alvsanand\.com/);
});

test("the unconditional violations are the count, the tail and the banned frames", () => {
  const few = LIST_BODY_POST.replace("#TagOne #TagTwo #TagThree", "#TagOne #TagTwo");
  const checks = postCodeChecks({
    text: few, wordCount: postWordCount(few), minWords: 5, maxWords: 60,
    format: "LIST BODY", closing: "SHARED EXPERIENCE", url: "",
  });
  assert.equal(checks.violations.length, 1);
  assert.match(checks.violations[0], /hashtags: 2 found, the rules require 3 to 5/);

  const noSource = LIST_BODY_POST.replace("Source here: SOME_URL", "Read the write-up.");
  const missing = postCodeChecks({ text: noSource, wordCount: 20, minWords: 5, maxWords: 60, format: "LIST BODY" });
  assert.match(missing.violations.join(" "), /source line/);

  const over = postCodeChecks({ text: LIST_BODY_POST, wordCount: 62, minWords: 5, maxWords: 60, format: "LIST BODY" });
  assert.match(over.violations.join(" "), /word count: 62 body words, above the 60 maximum — cut at least 2 words/);

  const banned = postCodeChecks({
    text: `Most people think the queue is the problem.\n\n${LIST_BODY_POST}`,
    wordCount: 20, minWords: 5, maxWords: 60, format: "LIST BODY",
  });
  assert.match(banned.violations.join(" "), /banned frame: "most people think"/);

  // A curly apostrophe is the same banned string.
  const curly = postCodeChecks({
    text: `It’s a common misconception that X.\n\n${LIST_BODY_POST}`,
    wordCount: 20, minWords: 5, maxWords: 60, format: "LIST BODY",
  });
  assert.match(curly.violations.join(" "), /it's a common misconception/);
});

test("a shape or closing defect is a stated FAIL, not an unconditional violation", () => {
  const twoLists = LIST_BODY_POST.replace("- item three", "- item three\n\nA bridge.\n\n- stray item");
  const shape = postCodeChecks({ text: twoLists, wordCount: 20, minWords: 5, maxWords: 60, format: "LIST BODY", closing: "SHARED EXPERIENCE" });
  assert.deepEqual(shape.violations, []);
  assert.match(renderPostCodeChecks(shape), /Format: LIST BODY assigned.*FAIL: 2 lists/);

  const prose = postCodeChecks({ text: LIST_BODY_POST, wordCount: 20, minWords: 5, maxWords: 60, format: "PURE PROSE", closing: "SHARED EXPERIENCE" });
  assert.match(renderPostCodeChecks(prose), /FAIL: 1 list\(s\); PURE PROSE carries no list at all/);

  const stack = "One line.\n\nAnother line.\n\nA real paragraph with two sentences. Second one.\n\nSource here: SOME_URL\n\n#a #b #c";
  const stacked = postCodeChecks({ text: stack, wordCount: 20, minWords: 5, maxWords: 60, format: "PURE PROSE" });
  assert.match(renderPostCodeChecks(stacked), /two single-sentence paragraphs in a row/);

  const question = postCodeChecks({ text: LIST_BODY_POST, wordCount: 20, minWords: 5, maxWords: 60, format: "LIST BODY", closing: "DIRECT QUESTION" });
  assert.deepEqual(question.violations, []);
  assert.match(renderPostCodeChecks(question), /Closing: DIRECT QUESTION assigned.*FAIL/);

  const asked = LIST_BODY_POST.replace("A two-sentence close. Second close sentence.", "A closing line here. Does it end on the question?");
  const hot = postCodeChecks({ text: asked, wordCount: 20, minWords: 5, maxWords: 60, format: "LIST BODY", closing: "HOT TAKE" });
  assert.match(renderPostCodeChecks(hot), /Closing: HOT TAKE assigned.*FAIL/);
});

test("the attribution host fact states the host class and leaves the consequence to the prompts", () => {
  const own = attributionHostFact("https://datahub-local.alvsanand.com/blog/x");
  assert.equal(own.own, true);
  assert.equal(own.fact, "Attribution host: datahub-local.alvsanand.com is under alvsanand.com.");
  const other = attributionHostFact("https://www.databricks.com/blog/x");
  assert.equal(other.own, false);
  assert.equal(other.fact, "Attribution host: www.databricks.com is not under alvsanand.com.");
  assert.match(attributionHostFact("").fact, /carries no URL/);
});
