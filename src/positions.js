const { retrieve, assess } = require("./policy");
const fields = {
  paymentDays: "payment",
  renewalDays: "renewal",
  terminationDays: "termination",
  liabilityMonths: "cap",
};
function playbook(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw Error("Expected a JSON object.");
  const overrides = {};
  for (const [key, n] of Object.entries(input)) {
    if (!Object.hasOwn(fields, key)) throw Error("Unknown threshold: " + key);
    const max = key === "liabilityMonths" ? 99 : 365;
    if (!Number.isInteger(n) || n < 1 || n > max)
      throw Error(key + " must be an integer from 1 to " + max + ".");
    const id = fields[key],
      original = retrieve(id);
    overrides[id] = {
      ...original,
      rule: original.rule.replace(/\d+/, String(n)),
      source: "Uploaded playbook · " + key,
      custom: true,
    };
  }
  return overrides;
}

function enrich(f) {
  // Only compare independently measured obligations. Different scopes may
  // justify different values, so do not automatically choose a winner.
  if (f.sourceMatches.length > 1 && !f.ocrHold) {
    const terms = f.sourceMatches.flatMap((m) => {
      const value = assess(f.id, m.text, f.policy).focus;
      return value ? [{ ref: m.ref, ...value }] : [];
    });
    if (new Set(terms.map((t) => t.value)).size > 1) {
      f.inconsistent = terms;
      f.why =
        "Potential conflict across sections. " +
        terms.map((t) => t.ref + " sets " + t.text).join(", ") +
        ". Check scope and precedence.";
      f.needsHuman = true;
    }
  }
  if (f.id === "cap" && f.status === "Deviation") f.needsHuman = true;
}

function score(f) {
  const unresolved = f.status !== "Compliant" || f.escalate;
  const factors = {
    impact: unresolved ? ({ High: 4, Moderate: 2 }[f.risk] ?? 1) : 0,
    deviation: f.status === "Deviation" ? 3 : 0,
    uncertainty:
      f.inconsistent ||
      f.conflict ||
      f.ocrHold ||
      ["Missing", "Ambiguous", "Policy gap", "Insufficient evidence"].includes(
        f.status,
      )
        ? 2
        : 0,
    review: f.escalate ? 1 : 0,
  };
  return { value: Object.values(factors).reduce((a, b) => a + b, 0), factors };
}

function alternatives(f) {
  if (!f.edit || !f.focus || f.blocked || f.status !== "Deviation") return [];
  const { limit, unit } = f.focus;
  // These are candidate negotiating positions, never extra playbook rules.
  const other =
    f.id === "cap"
      ? Math.max(1, Math.floor(limit / 2))
      : Math.min(365, limit + 15);
  return [...new Set([limit, other])].flatMap((n) => {
    const rule = { ...f.policy, rule: f.policy.rule.replace(/\d+/, String(n)) };
    const option = assess(f.id, f.original, rule);
    if (option.quote !== f.quote || !option.edit) return [];
    const revised = f.original.replace(f.quote, () => option.edit);
    const check = assess(f.id, revised, f.policy);
    if (check.status !== "Compliant" || check.focus?.value !== n) return [];
    return [
      {
        label:
          (n === limit ? "Playbook" : "Alternative") + " · " + n + " " + unit,
        edit: option.edit,
      },
    ];
  });
}
module.exports = { playbook, enrich, score, alternatives };
