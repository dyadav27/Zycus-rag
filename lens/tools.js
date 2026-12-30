const { review } = require("../src/review-core");
const { playbook } = require("../src/positions");
const { proposedChanges } = require("./redlines");
const { originalWord } = require("./original-word");

function acceptedText(r) {
  const findings = r.findings.filter(
    (f) => r.decisions?.[f.id]?.state === "Accepted",
  );
  if (!findings.length) return r.text;
  const patches = proposedChanges({ ...r, findings });
  let text = r.text,
    limit = text.length;
  for (const p of patches.reverse()) {
    if (p.end > limit)
      throw Error("Overlapping edits. Review the decisions first.");
    text = text.slice(0, p.start) + p.value + text.slice(p.end);
    limit = p.start;
  }
  return text;
}
function metrics(findings) {
  return {
    Deviations: findings.filter((f) => f.status === "Deviation").length,
    Critical: findings.filter((f) => f.priority === "Critical").length,
    "Compliant rules": findings.filter(
      (f) => f.status === "Compliant" && f.policy,
    ).length,
    "Needs review": findings.filter((f) => f.escalate).length,
    Missing: findings.filter((f) => f.status === "Missing").length,
  };
}
async function compare(r) {
  const text = acceptedText(r);
  const opts = { capConflict: r.capConflict, thresholds: r.thresholds };
  // Both measurements use the same local policy version, even for AI uploads.
  const evaluate = async (source) => {
    const report = await review(source, null, [], r.name, opts);
    for (const f of report.findings) {
      const original = r.findings.find((o) => o.id === f.id);
      if (
        original?.ocrHold ||
        (original?.blocked &&
          !original.conflict &&
          original.status === "Ambiguous")
      ) {
        Object.assign(f, {
          status: "Ambiguous",
          priority: original.priority,
          escalate: true,
          why: original.why,
        });
      }
    }
    return report.findings;
  };
  const before = await evaluate(r.text);
  const after = text === r.text ? before : await evaluate(text);
  const rows = [...new Set([...before, ...after].map((f) => f.id))].map(
    (id) => {
      const x = before.find((f) => f.id === id),
        y = after.find((f) => f.id === id);
      return {
        id,
        title: (x || y).title,
        before: x?.status || "Absent",
        after: y?.status || "Absent",
        reason: y?.why || "No longer located. Verify removal.",
        review: !!y?.escalate,
      };
    },
  );
  return { before: metrics(before), after: metrics(after), rows };
}
const subjects = {
  payment: /\b(pay\w*|invoic\w*|billing|net \d+)\b/i,
  cap: /\b(cap|liability|exposure|liable)\b/i,
  damages: /\b(damages|lost profits|indirect losses)\b/i,
  termination: /\b(terminat\w*|end early|early exit|cancel\w*)\b/i,
  renewal: /\b(renew\w*|extension|rollover)\b/i,
  indemnity: /\b(indemni\w*|hold harmless|defend)\b/i,
  law: /\b(law|jurisdiction|forum|courts?)\b/i,
  data: /\b(own\w*|data rights|reuse|derivative works)\b/i,
};
function answer(r, question) {
  const q = question.trim().toLowerCase();
  if (!q) return [];
  // Avoid presenting a general topic match as support for an absent detail.
  const specifics =
    q.match(
      /\b(?:penalt\w*|surviv\w*|subcontract\w*|refund\w*|warrant\w*|arbitration|insurance|bankruptcy|discount\w*|interest|late fees?|tax\w*|currency|breach|force majeure|privacy|audit\w*)\b/g,
    ) || [];
  const supports = (s) => specifics.every((k) => s.toLowerCase().includes(k));
  const askWhy = /why|suggest|propos|replace|change/.test(q);
  const escalation = /escalat|legal review|legal approval|counsel/.test(q);
  const financial = /financial|monetary|commercial risk/.test(q);
  const risks = /risk|favou?r|unfair|deviation|problem/.test(q);
  const topics = Object.keys(subjects).filter((k) => subjects[k].test(q));
  if (financial) topics.push("payment", "cap", "indemnity", "damages");
  const selected = r.findings.filter(
    (f) =>
      f.original &&
      !f.ocrHold &&
      supports(f.original) &&
      (topics.length ? topics.includes(f.id) : risks || escalation) &&
      (!escalation || f.escalate) &&
      (!risks || f.status !== "Compliant" || f.escalate),
  );
  if (selected.length)
    return selected.flatMap((f) =>
      f.sourceMatches
        .filter(
          (m) =>
            supports(m.text) &&
            r.text.slice(m.offset, m.offset + m.text.length) === m.text,
        )
        .map((m) => {
          const quote = specifics.length
            ? m.text.split(/(?<=[.!?])\s+/).find(supports) || m.text
            : [f.evidence, f.quote, f.sourceQuote].find(
                (t) => t && m.text.includes(t),
              ) || m.text;
          return {
            ref: m.ref,
            id: f.id,
            title: f.title,
            answer: specifics.length
              ? "Relevant wording from the agreement"
              : askWhy || escalation
                ? f.why + " " + f.rationale
                : f.why,
            quote,
          };
        }),
    );
  if (escalation || risks) return [];
  // Local extractive retrieval over individual sentences, including unmapped sections.
  const terms = [...new Set(q.match(/[a-z0-9]{3,}/g) || [])].filter(
    (t) =>
      !"the and about this does who what how our that are for with where when from which will have any there vendor customer agreement contract can tell please"
        .split(" ")
        .includes(t),
  );
  if (!terms.length) return [];
  const rows = r.clauses
    .filter(
      (c) =>
        supports(c.text) &&
        r.text.slice(c.offset, c.offset + c.text.length) === c.text &&
        !c.pages.some((p) => p.uncertain),
    )
    .flatMap((c) =>
      c.text
        .split(/(?<=[.!?])\s+/)
        .map((t) => ({
          ref: c.ref,
          title: "Source excerpt",
          quote: t,
          score: terms.filter((k) => t.toLowerCase().includes(k)).length,
        })),
    );
  return rows
    .filter(
      (t) =>
        supports(t.quote) &&
        t.score >= Math.max(1, Math.ceil(terms.length * 0.6)),
    )
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}
module.exports = { answer, compare, acceptedText, playbook, originalWord };
