// Example templates identify wording, never supply amounts or evidence.
const examples = require("../data/clause-patterns.json");
const number = String.raw`(?:[a-z]+(?:[-\s][a-z]+)?\s+\(\d{1,3}\)|\d{1,3})`;
const patterns = Object.fromEntries(
  Object.entries(examples).map(([id, rows]) => {
    const compiled = rows.map((row) => {
      const [before, after] = row.split(/\{days\}|\{months\}/);
      const literal = (s) =>
        s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll(" ", "\\s+");
      const unit = id === "cap" ? "months?" : "(?:calendar\\s+)?days?";
      return new RegExp(
        "\\b" +
          literal(before) +
          "(" +
          number +
          "\\s+" +
          unit +
          ")\\b['’]?" +
          literal(after),
        "gid",
      );
    });
    return [id, compiled];
  }),
);
function exampleMatches(id, text, includeConditions = false) {
  const found = new Map();
  for (const re of patterns[id] || []) {
    for (const m of text.matchAll(re)) {
      const start = m.indices[1][0];
      if (id === "termination" && !includeConditions) {
        const end = text.indexOf(".", start);
        const sentence = text.slice(
          text.lastIndexOf(".", start) + 1,
          end < 0 ? text.length : end,
        );
        if (
          /\b(?:if|breach\w*|default|insolvency|for cause|in the event|may not|cannot)\b/i.test(
            sentence,
          )
        )
          continue;
      }
      found.set(start, { start, text: m[1] });
    }
  }
  return [...found.values()];
}

function assessExample(id, s, policy, prior, words) {
  if (!patterns[id]) return prior;
  const matches = exampleMatches(id, s, true);
  if (!matches.length) return prior;
  const unclear = (why) => ({
    status: "Ambiguous",
    why,
    quote: "",
    edit: "",
    partial: false,
  });
  const focus = matches[0];
  const from = s.lastIndexOf(".", focus.start) + 1;
  const end = s.indexOf(".", focus.start);
  const sentence = s.slice(from, end < 0 ? s.length : end + 1);
  const conditional =
    /\b(?:except|unless otherwise|notwithstanding|business days|subject to|provided that|if|may not|shall not be|cannot|no earlier than|no fewer than|no more than|at most|up to|not less than|not more than)\b/i;
  const cause =
    /\b(?:breach|default|failure|insolvency|uncured|for cause|in the event)\b/i;
  if (
    matches.length !== 1 ||
    conditional.test(sentence) ||
    (id === "termination" && cause.test(sentence)) ||
    (prior.focus && prior.focus.start !== focus.start)
  )
    return unclear("Check competing time limits, conditions and exceptions.");
  if (prior.focus) return prior;
  // Never resolve a second period or a mismatched written number by guessing.
  const durations = s.match(
    id === "cap"
      ? /\d+\)?\s+months?\b/gi
      : /\d+\)?\s+(?:calendar\s+|business\s+)?days?\b|\bnet[\s-]*\d+/gi,
  );
  if (durations?.length !== 1 || conditional.test(s))
    return unclear("Check scope and competing time limits.");
  const n = Number(focus.text.match(/\d+/)[0]),
    limit = Number(policy.rule.match(/\d+/)[0]);
  const written = focus.text.match(/^([\s\S]+?)\s+\(\d+\)/)?.[1];
  if (
    !n ||
    (written &&
      (written.toLowerCase().replace(/\s+/g, "-") !== words(n) ||
        !words(limit)))
  )
    return unclear("Verify the written and numeric periods.");
  const unit = id === "cap" ? "months" : "days";
  const gap = id === "renewal" && !/without penalty|penalty-free/i.test(s);
  const bad = id === "cap" ? n > limit : n < limit;
  const why =
    n +
    " " +
    unit +
    (bad ? (id === "cap" ? " exceeds " : " falls below ") : " meets ") +
    "the " +
    limit +
    "-" +
    unit.slice(0, -1) +
    (id === "cap" ? " ceiling." : " minimum.") +
    (gap ? " Penalty-free cancellation is unconfirmed." : "");
  let replacement = focus.text.replace(/\d+/, String(limit));
  if (written) {
    let word = words(limit);
    if (written === written.toUpperCase()) word = word.toUpperCase();
    else if (/^[A-Z]/.test(written))
      word = word[0].toUpperCase() + word.slice(1);
    replacement = word + replacement.slice(written.length);
  }
  const quote = id === "cap" ? focus.text : sentence.trim();
  const edit =
    quote.replace(focus.text, replacement) +
    (gap ? " Either party may cancel the renewal without penalty." : "");
  return {
    status: bad ? "Deviation" : gap ? "Ambiguous" : "Compliant",
    why,
    quote,
    edit: bad ? edit : "",
    partial: gap,
    focus: { ...focus, value: n, unit, limit },
  };
}
module.exports = { exampleMatches, assessExample };
