// CUAD-informed paraphrases only nominate a source for manual review.
const cues = require("../data/review-cues.json");
const period = String.raw`(?:[a-z-]+ \(\d+\)|\d+|one|two|three|six|ten|fifteen|thirty|sixty|ninety) (?:calendar )?(?:days?|months?|weeks?)`;
const rx = new RegExp(
  "\\b(?:" +
    cues.termination.map((c) => c.replace("{period}", period)).join("|") +
    ")\\b",
  "i",
);
function reviewCue(id, text) {
  if (id !== "termination" || !/terminat|cancel|end the agreement/i.test(text)) return false;
  const sentences = text.split(/[.;!?]+/);
  return sentences.some((s) => {
    const t = s
      .replace(/(\d)-days/gi, "$1 days")
      .replace(/[",\u2019']/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!rx.test(t)) return false;
    return !/\b(?:if|breach\w*|default\w*|insolven\w*|fail\w*|violation|for cause|with cause|by agreement|vote|mutual|at the expiration|in accordance with|beyond such|such condition|expiration of|end of the term|in the event|subject to|unless|nonpayment|bankrupt\w*|provided that|pursuant to|upon occurrence|following the occurrence|not be terminated|loss of|dissolution|change of control|conviction|cure|material adverse|force majeure|nonperformance)\b/i.test(
      t,
    );
  });
}
module.exports = { reviewCue };
