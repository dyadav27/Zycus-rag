const test = require("node:test"),
  a = require("node:assert/strict");
const { review } = require("../src/review"),
  { session } = require("../src/groq");
const { sections } = require("../src/parser"),
  { topics } = require("../src/policy");
const { candidates } = require("../src/retrieval");
const sample = require("fs").readFileSync("data/sample.txt", "utf8");
test("Northwind recall for all seven rules and damages", () => {
  const shortlist = candidates(
    { clauses: sections(sample) },
    Object.keys(topics),
  );
  a.equal(shortlist.clauses.length, 6);
  for (const [id, ref] of Object.entries({
    cap: 3,
    law: 6,
    damages: 3,
    indemnity: 4,
    data: 5,
    payment: 2,
    renewal: 1,
    termination: 1,
  }))
    a.ok(shortlist.options[id].includes("§" + ref));
});
test("large source and unrelated sections stay out of extraction", async () => {
  const full = sample + "\n9. Miscellaneous. " + "unrelated ".repeat(4000);
  const model = session(async (job) => {
    a.equal(job.stage, "extraction");
    a.ok(!JSON.stringify(job.input).includes("unrelated"));
    a.ok(JSON.stringify(job.input).length < 4000);
    throw Error("rate");
  });
  await a.rejects(review(full, model), /rate/);
  a.equal(model.trace[0].state, "Failed");
});
test("HTTP differentiates application limit, provider 429 and concurrent review", async (t) => {
  process.env.GROQ_API_KEY = "mock-key";
  process.env.APP_REVIEWS_PER_MINUTE = "3";
  const groq = require("../src/groq");
  let fail, started;
  const ready = new Promise((r) => (started = r));
  t.mock.method(
    groq,
    "session",
    () => async () =>
      new Promise((_, reject) => {
        fail = reject;
        started();
      }),
  );
  const server = require("../server");
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const post = async () => {
    const res = await fetch(
      "http://127.0.0.1:" + server.address().port + "/review",
      { method: "POST", headers: { "X-Document": "sample.txt" }, body: sample },
    );
    return [res.status, (await res.json()).code];
  };
  const first = post();
  await ready;
  a.deepEqual(await post(), [409, "REVIEW_BUSY"]);
  fail(Object.assign(Error("rate"), { retryAfter: 60 }));
  a.deepEqual(await first, [429, "GROQ_RATE_LIMIT"]);
  const again = new Promise((resolve) => (started = resolve));
  const next = post();
  await again;
  fail(Error("unavailable"));
  a.deepEqual(await next, [503, "PROVIDER_FAILURE"]);
  a.deepEqual(await post(), [429, "APP_RATE_LIMIT"]);
});

test("ChromaDB topic references constrain Groq extraction candidates", async () => {
  const selectedText = "Payment shall be made within thirty days.";
  const unrelatedText = "The supplier shall maintain insurance coverage.";
  const model = session(async (job) => {
    a.equal(job.stage, "extraction");
    a.deepEqual(job.input.options.payment, ["§9"]);
    a.deepEqual(
      job.input.clauses.map((clause) => clause.ref),
      ["§9"],
    );
    return {
      rows: { payment: { ref: "§9" } },
      sources: { payment: "GroqCloud" },
      model: "mock",
    };
  });
  const result = await model(
    "Select payment evidence.",
    {
      clauses: [
        { ref: "§1", text: unrelatedText },
        { ref: "§9", text: selectedText },
      ],
      names: { payment: "Payment terms" },
      options: { payment: ["§9"] },
    },
    ["payment"],
    ["quote"],
  );
  a.equal(result.payment.quote, selectedText);
});

test("split payment keeps its exact span and excludes nearby deadlines", async () => {
  const text =
    "Payment terms\n\nInvoices must be settled within\n15 days of receipt.\nAudit reports are due within 7 days.";
  const r = await review(text);
  const f = r.findings.find((f) => f.id === "payment");
  a.equal(f.status, "Deviation");
  a.ok(text.includes(f.quote));
  a.match(f.edit, /30 days/);
  a.doesNotMatch(f.original, /Audit/);
  a.equal(r.clauses.length, 2);
});

test("paraphrases and insurance or administrative decoys", async () => {
  const text = [
    "1. The maximum financial exposure shall not exceed fees paid in the prior 18 months.",
    "2. Maintain public liability insurance for 24 months.",
    "3. Either party may end this agreement without cause.",
    "4. The term rolls over for another year.",
    "5. Invoice copies must be archived.",
    "6. Each invoice must be settled within 45 days.",
  ].join("\n");
  const r = await review(text);
  for (const [id, ref] of Object.entries({
    cap: 1,
    termination: 3,
    renewal: 4,
    payment: 6,
  }))
    a.equal(r.findings.find((f) => f.id === id).ref, "§" + ref);
});

test("a model cannot cite insurance as payment evidence", async () => {
  const text =
    "1. Invoices payable within 15 days.\n2. Insurance reports within 7 days.";
  const model = async (_, input, ids) =>
    Object.fromEntries(
      ids.map((id) => [
        id,
        { quote: id === "payment" ? "Insurance reports" : "" },
      ]),
    );
  const r = await review(text, model);
  const f = r.findings.find((f) => f.id === "payment");
  a.equal(f.ref, "§1");
  a.equal(f.edit, "");
  a.doesNotMatch(f.sourceQuote || "", /Insurance/);
});
