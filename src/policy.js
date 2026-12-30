const { exampleMatches, assessExample } = require("./examples");
const { reviewCue } = require("./review-cues");
const rules = require("../data/rules.json");
const topics = {
  data: [
    "Data ownership",
    /data ownership|(?:data|customer content|records|information).{0,100}\b(?:own\w*|property|belong\w*|title)\b|(?:owns?|ownership of|title to|rights in).{0,60}\b(?:data|records|customer content|information)\b/is,
    "High",
  ],
  indemnity: [
    "Indemnification",
    /indemn|hold.{0,40}harmless|defend.{0,60}(?:against|claims)/is,
    "High",
  ],
  cap: [
    "Liability cap",
    /(?:limit\w*|cap\w*|maximum|aggregate|total|unlimited).{0,35}\b(?:liability|exposure|responsibility)\b|(?:liability|exposure|amount recoverable|liable).{0,100}(?:exceed|limited to|capped|no more than|unlimited)|\bliability cap\b/is,
    "High",
  ],
  law: [
    "Governing law",
    /governed\s+by|governing\s+law|choice\s+of\s+law|exclusive\s+jurisdiction|laws\s+of\s+[^.]{0,55}(?:govern|apply)|(?:governed|construed|interpreted)[^.]{0,80}\blaws?\s+of\b|construed\s+in\s+accordance\s+with/i,
    "High",
  ],
  payment: [
    "Payment terms",
    /\b(?:payment terms|(?<!paid\sor\s)payable|pay\b(?!\s+(?:damages|a penalty))|net[\s-]*\d|payment\s+(?:is|shall|due|must|within))|(?:invoice\w*|amounts due).{0,80}(?:due|settle|remit|paid|within)|(?:settle|remit|paid).{0,50}invoices?/is,
    "Moderate",
  ],
  termination: [
    "Termination for convenience",
    /(?:terminat\w*|cancel|end\s+this\s+agreement)[^.;]{0,80}(?:convenience|without\s+cause|at\s+will|without\s+(?:giving\s+)?reason)|(?:may|right\s+to)\s+(?:at\s+any\s+time\s+)?terminate\s+(?:this\s+agreement\s+)?(?:at\s+any\s+time|for\s+any\s+reason)(?![^.;]{0,130}\b(?:if|breach|default|cause|failure|insolvency|in\s+the\s+event)\b)|\beither\s+party\s+may\s+terminate\s+this\s+agreement\s+(?:upon|on|with|by)\s+(?![^.;]{0,150}\b(?:if|breach|default|failure|insolvency)\b)[^.;]{0,42}days?['’]?\s+(?:prior\s+)?written\s+notice/i,
    "Moderate",
  ],
  renewal: [
    "Auto-renewal",
    /\brenew\w*|auto[- ]?renew|automatically (?:extend|continue)|rolls? over/i,
    "Moderate",
  ],
  damages: [
    "Consequential damages",
    /(?:consequential|indirect|special)\s+damages|lost profits|loss of profits/i,
    "Unknown",
  ],
};
function retrieve(id) {
  return rules[id] ?? null;
}
function locate(parts, id) {
  return parts.filter(
    (c) =>
      topics[id][1].test(c.text) ||
      exampleMatches(id, c.text).length ||
      reviewCue(id, c.text),
  );
}
const drafts = {
  data: "All data processed under this Agreement remains the property of Zycus or its customer, where applicable.",
  indemnity:
    "Each party shall indemnify, defend, and hold harmless the other party from and against claims, damages, liabilities, and expenses arising out of the indemnifying party's use of the services.",
};
function monthWords(n) {
  const small =
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
      " ",
    );
  if (n < 20) return small[n];
  if (n >= 100) return null;
  const tens =
    "zero ten twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
  return tens[Math.floor(n / 10)] + (n % 10 ? "-" + small[n % 10] : "");
}
function assess(id, s, policy) {
  const prior = standardAssessment(id, s, policy);
  return s && policy ? assessExample(id, s, policy, prior, monthWords) : prior;
}
function standardAssessment(id, s, policy) {
  const result = (status, why, quote = "", edit = "", partial = false) => ({
    status,
    why,
    quote,
    edit,
    partial,
  });
  const unclear = (why) => result("Ambiguous", why);
  if (!s)
    return result(
      "Missing",
      "No matching provision located. Check the source for alternate wording.",
    );
  if (!policy)
    return result(
      "Policy gap",
      "No rule covers this exclusion. Check whether the allocation is acceptable.",
      s.match(/[^.]*consequential damages[^.]*/i)?.[0].trim(),
    );
  if (id === "cap") {
    // Keep the clause for context, but replace only the matched duration.
    const periods = [
      ...s.matchAll(/(?:\(\s*(\d+)\s*\)|\b(\d+))(\s+months?\b)/gi),
    ].filter((m) =>
      /\b(?:fees|payments)[^.]{0,100}$/i.test(
        s.slice(Math.max(0, m.index - 110), m.index),
      ),
    );
    if (periods.length !== 1)
      return unclear(
        "Could not isolate one unambiguous fees-based liability-cap period. Confirm the cap wording.",
      );
    const m = periods[0],
      months = Number(m[1] || m[2]);
    const limit = Number(policy.rule.match(/\d+/)[0]);
    let start = m.index,
      value = String(limit);
    if (m[1]) {
      const words = monthWords(months);
      const prefix =
        words &&
        new RegExp("\\b" + words.replace("-", "[-\\s]+") + "\\s*$", "i").exec(
          s.slice(0, start),
        );
      if (!prefix || !monthWords(limit))
        return unclear("Verify the written and numeric liability periods.");
      start = prefix.index;
      let replacement = monthWords(limit);
      if (prefix[0] === prefix[0].toUpperCase())
        replacement = replacement.toUpperCase();
      else if (/^[A-Z]/.test(prefix[0]))
        replacement = replacement[0].toUpperCase() + replacement.slice(1);
      value = replacement + " (" + limit + ")";
    }
    const phrase = s.slice(start, m.index + m[0].length);
    const finding =
      months <= limit
        ? result(
            "Compliant",
            months + " months is within the " + limit + "-month ceiling.",
            phrase,
          )
        : result(
            "Deviation",
            months + " months exceeds the " + limit + "-month ceiling.",
            phrase,
            value + m[3],
          );
    return {
      ...finding,
      focus: { start, text: phrase, value: months, limit, unit: "months" },
    };
  }
  if (id === "law")
    return unclear(
      /headquarters/i.test(s)
        ? "Vendor headquarters determines the forum. Confirm the actual jurisdiction and neutrality with counsel."
        : "Counsel must confirm neutrality or favorability. No approved list supplied.",
    );
  if (
    id === "data" &&
    s
      .replace(/\s+/g, " ")
      .includes(
        drafts.data.slice(0, -1) + ", while insights and derivative works",
      ) &&
    /Vendor may use such data/i.test(s)
  )
    return unclear(
      "Ownership was revised. The separate product-improvement permission still requires review.",
    );
  if (id in drafts) {
    const match =
      id === "data"
        ? s.match(/All data[^.]*?owned by Vendor[^.]*\./i)
        : s.match(
            /Customer shall indemnify[^.]*\.\s*Vendor shall have no indemnification obligations[^.]*\./i,
          );
    if (
      match &&
      id === "data" &&
      match[0].includes(", and Vendor may use") &&
      /insights, and derivative works/i.test(match[0])
    )
      return result(
        "Deviation",
        "Vendor takes title to data. Preserve existing treatment of derivative works and reuse for separate review.",
        match[0].split(", and Vendor may use")[0],
        drafts.data.slice(0, -1) +
          ", while insights and derivative works generated through Vendor's platform in connection with the services remain owned by Vendor",
        true,
      );
    if (match)
      return result(
        "Deviation",
        id === "data"
          ? "Vendor takes title. Restore customer ownership. Negotiate derivative works and reuse rights separately."
          : "Only Customer owes indemnity. Make the duty reciprocal and review the scope of covered claims.",
        match[0],
        drafts[id],
        true,
      );
    if (
      (id === "indemnity" &&
        /each\s+party\s+shall\s+indemnify(?:,\s*defend,\s*and\s+hold\s+harmless)?\s+the\s+other/i.test(
          s,
        ) &&
        !/\b(no|except|unless)\b/i.test(s)) ||
      (id === "data" && s.replace(/\s+/g, " ").includes(drafts.data))
    )
      return result("Compliant", "Express language matches the rule.", s);
    return unclear("Confirm the parties, scope and exceptions.");
  }
  const pattern = {
    payment: /(?:within\s+(\d+)\s+(?:calendar\s+)?days|net[\s-]*(\d+))/gi,
    termination:
      /(?:terminate|end|cancel)\s+(?:this\s+agreement\s+)?(?:for\s+convenience|without\s+cause|at\s+will|for\s+any\s+reason)\s+(?:upon|with|on|by)\s+(?:giving\s+)?(\d+)\s+days?['’]?\s+(?:prior\s+)?written\s+notice/gi,
    renewal:
      /(?:non-renewal|renewal notice|notice)[^.]{0,35}?(\d+)\s+days?(?=\s+(?:prior|before))/gi,
  }[id];
  const matches = [...s.matchAll(pattern)].filter((m) => {
    if (id !== "payment") return true;
    const sentence = s.slice(
      s.lastIndexOf(".", m.index) + 1,
      m.index + m[0].length,
    );
    return topics.payment[1].test(sentence) || /^\s*within\b/i.test(sentence);
  });
  if (
    matches.length !== 1 ||
    /\b(?:except|unless otherwise|business days|notwithstanding)\b/i.test(s)
  )
    return unclear(
      "Cannot isolate a single unconditional notice or payment period.",
    );
  const m = matches[0],
    n = Number(m[1] || m[2]),
    min = Number(policy.rule.match(/\d+/)[0]);
  const start = s.lastIndexOf(".", m.index) + 1,
    end = s.indexOf(".", m.index);
  const q = s.slice(start, end < 0 ? undefined : end + 1).trim();
  if (
    id === "payment" &&
    !topics.payment[1].test(q) &&
    !/^(?:within|net)\s/i.test(q)
  )
    return unclear("The deadline may relate to another obligation.");
  const gap = id === "renewal" && !/without penalty|penalty-free/i.test(s);
  const reason =
    n +
    " days " +
    (n < min ? "falls below" : "meets") +
    " the " +
    min +
    "-day minimum." +
    (gap ? " Penalty-free cancellation is unconfirmed." : "");
  const duration = m[0].match(/\d+\s+(?:calendar\s+)?days?\b|\bnet[\s-]*\d+/i);
  if (!duration) return unclear("Verify the exact notice or payment period.");
  const focus = {
    start: m.index + duration.index,
    text: duration[0],
    value: n,
    limit: min,
    unit: "days",
  };
  if (n >= min)
    return { ...result(gap ? "Ambiguous" : "Compliant", reason, q), focus };
  return {
    ...result(
      "Deviation",
      reason,
      q,
      q.replace(m[0], m[0].replace(String(n), String(min))) +
        (gap ? " Either party may cancel the renewal without penalty." : ""),
      gap,
    ),
    focus,
  };
}
module.exports = { topics, retrieve, locate, assess, drafts };
