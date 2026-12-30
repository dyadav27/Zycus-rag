const test = require("node:test");
const assert = require("node:assert/strict");
const patterns = require("../data/clause-patterns.json");
const { review } = require("../src/review-core");
const { rank } = require("../src/retrieval");
const { acceptedText } = require("../lens/tools");
const { assess, retrieve } = require("../src/policy");
for (const [id, rows] of Object.entries(patterns)) {
  test(
    id +
      " examples bind to the original duration and recheck under the same policy",
    async () => {
      const cap = id === "cap";
      const unit = cap ? "months" : "days";
      const cases = cap
        ? [
            ["18", "12"],
            ["eighteen (18)", "twelve (12)"],
          ]
        : [
            ["15", "30"],
            ["fifteen (15)", "thirty (30)"],
          ];
      const failures = [];
      for (const row of rows)
        for (const [old, next] of cases) {
          const target = old + " " + unit;
          const text =
            "1. " +
            row.replace(/\{.*?\}/, target) +
            (id === "renewal" ? " without penalty." : ".");
          const r = { text, ...(await review(text, null)) };
          const f = r.findings.find((f) => f.id === id);
          try {
            assert.equal(f.status, "Deviation");
            assert.equal(f.focus.text, target);
            assert.equal(text.slice(f.focus.start, f.focus.end), target);
            r.decisions = { [id]: { state: "Accepted", edit: f.edit } };
            const revised = acceptedText(r);
            assert.equal(revised, text.replace(target, next + " " + unit));
            assert.equal(assess(id, revised, retrieve(id)).status, "Compliant");
          } catch (e) {
            failures.push(text + " " + e.message.slice(0, 80));
          }
        }
      assert.deepEqual(failures, []);
    },
  );
}
test("do not change conditional, competing or inconsistent terms", () => {
  for (const [id, s] of [
    ["payment", "Invoices fall due ten (15) days after receipt."],
    ["payment", "Invoices are due 15 days after receipt if the buyer agrees."],
    [
      "termination",
      "If a breach occurs, either party may terminate this agreement on 7 days written notice.",
    ],
    [
      "termination",
      "This agreement may not be terminated by either party upon 10 days written notice.",
    ],
    [
      "cap",
      "Liability is capped at 18 months of fees or 24 months of charges.",
    ],
    [
      "payment",
      "Payment is due 15 days after receipt. Invoices fall due 45 days after receipt.",
    ],
    ["renewal", "Decline renewal at least 15 business days before expiry."],
  ])
    assert.equal(assess(id, s, retrieve(id)).edit, "", s);
});
test("specific terms outrank a generic heading in lexical fallback", () => {
  const r = rank(
    [
      { ref: "A", text: "Payment terms are specified elsewhere." },
      { ref: "B", text: "Invoices fall due 14 days after receipt." },
    ],
    "payment",
  );
  assert.equal(r[0].ref, "B");
});

test("a breach trigger after the notice is not convenience evidence", async () => {
  const r = await review(
    "1. Either party may terminate this agreement upon 15 days prior written notice to the other party if the other party breaches a material term.",
    null,
  );
  assert.equal(r.findings.find((f) => f.id === "termination").found, false);
});
