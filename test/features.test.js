const test = require("node:test");
const assert = require("node:assert/strict");
const { review } = require("../src/review-core");
const { answer, compare, acceptedText, playbook } = require("../lens/tools");
const { session } = require("../src/groq");
const payment = (r) => r.findings.find((f) => f.id === "payment");

test("playbook rejects unknown or unsafe values", () => {
  for (const input of [
    null,
    [],
    { paymentDays: "30" },
    { paymentDays: 0 },
    { renewalDays: 366 },
    { liabilityMonths: 100 },
    { other: 10 },
  ])
    assert.throws(() => playbook(input));
});
test("custom deadlines, alternative and accepted-only reassessment", async () => {
  const text =
    "1. Payment terms\nInvoices are payable within 15 calendar days. Notify support within 2 days.";
  const r = await review(text, null, [], "a.txt", {
    thresholds: { paymentDays: 45 },
  });
  r.text = text;
  const f = payment(r);
  assert.equal(f.focus.text, "15 calendar days");
  assert.equal(f.focus.limit, 45);
  assert.equal(f.alternatives.length, 2);
  assert.equal(acceptedText(r), text);
  r.decisions = {
    payment: { state: "Accepted", edit: f.alternatives[1].edit },
  };
  assert.equal(acceptedText(r), text.replace("15", "60"));
  const result = await compare(r);
  assert.equal(result.after.Deviations, result.before.Deviations - 1);
  assert.equal(r.text, text);
});
test("conflicting deadlines block edits and retain both citations", async () => {
  const f = payment(
    await review(
      "1. Payment Net-15.\n2. Invoices payable within 45 days.",
      null,
    ),
  );
  assert.deepEqual(
    f.inconsistent.map((t) => t.value),
    [15, 45],
  );
  assert.equal(f.blocked, true);
  assert.equal(f.status, "Ambiguous");
  assert.deepEqual(f.alternatives, []);
  assert.equal(
    f.score.value,
    Object.values(f.score.factors).reduce((a, b) => a + b),
  );
});
test("extractive answers require source evidence", async () => {
  const text = "1. Payment terms\nInvoices payable within 15 days.";
  const r = { text, ...(await review(text, null)) };
  const [a] = answer(r, "When are invoices payable?");
  assert.equal(a.ref, "§1");
  assert.ok(r.text.includes(a.quote));
  assert.deepEqual(answer(r, "What late fees apply to payments?"), []);
  r.text = "Changed";
  assert.deepEqual(answer(r, "When are invoices payable?"), []);
});
test("provider cooldown suppresses repeat requests within a review", async () => {
  let count = 0;
  const extract = session(async () => {
    count++;
    return {
      rows: { payment: { local: true } },
      sources: { payment: "Deterministic" },
      retryAfter: 60,
      model: "Deterministic",
    };
  });
  const input = {
    names: { payment: "Payment terms" },
    clauses: [{ ref: "§1", text: "Payment Net 15." }],
    options: { payment: ["§1"] },
  };
  for (let i = 0; i < 2; i++)
    assert.equal(
      (await extract("", input, ["payment"])).payment.quote,
      input.clauses[0].text,
    );
  assert.equal(count, 1);
});
