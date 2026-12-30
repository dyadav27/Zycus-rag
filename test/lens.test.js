const test = require("node:test");
const assert = require("node:assert/strict");
const { buildWorkspace } = require("../lens/adapter");
const { review } = require("../src/review");
const { readFileSync } = require("node:fs");

const sample = readFileSync("test/liability.txt", "utf8")
  .trim()
  .replace(/\r?\n/g, "\r\n");
const noQuote = () => [];
function getEvidence(data, id) {
  const finding = data.findings.find((f) => f.id === id);
  return data.evidenceMap[finding.evidenceIds[0]];
}

test("Contract Lens separates same-section findings and keeps document offsets", async () => {
  const text = "Contract 📄\r\n" + sample;
  const split = text.indexOf("Each Party");
  const pages = [
    { start: 0, end: split, page: 1, method: "Digital PDF" },
    { start: split, end: text.length, page: 2, method: "Digital PDF" },
  ];
  const report = await review(text, null, pages, "Example.pdf");
  const data = buildWorkspace({ ...report, text }, noQuote);
  const cap = getEvidence(data, "cap");
  assert.equal(cap.pageLabel, "p. 2");
  assert.equal(cap.name, "Example.pdf");
  assert.equal(cap.startOffset, text.indexOf("eighteen (18) months"));
  assert.equal(
    text.slice(cap.startOffset, cap.endOffset),
    "eighteen (18) months",
  );
  assert.equal(
    data.clauses.find((c) => c.sectionNumber === "§9").evidenceIds.length,
    2,
  );
  assert.notEqual(cap.id, getEvidence(data, "damages").id);
});

test("mismatched focus, uncertain OCR and ambiguous AI quotes cannot create precise marks", async () => {
  const text = "1. Payment terms. Net 15.";
  const report = { ...(await review(text)), text };
  const payment = report.findings.find((f) => f.id === "payment");
  payment.focus.start++;
  assert.equal(
    getEvidence(buildWorkspace(report, noQuote), "payment").exact,
    false,
  );
  payment.focus.start--;
  report.clauses[0].pages = [{ page: 1, uncertain: true }];
  assert.equal(
    getEvidence(buildWorkspace(report, noQuote), "payment").exact,
    false,
  );
  report.clauses[0].pages = [];
  delete payment.focus;
  payment.evidence = "Net 15";
  assert.equal(
    getEvidence(
      buildWorkspace(report, () => [
        { start: 0, end: 6 },
        { start: 8, end: 14 },
      ]),
      "payment",
    ).exact,
    false,
  );
});

test("AI supplied excerpts are linked to the source without changing the draft", async () => {
  const text = "1. Vendor shall defend Customer against third-party claims.";
  const report = { ...(await review(text)), text };
  const finding = report.findings.find((f) => f.id === "indemnity");
  finding.evidence = "defend Customer";
  finding.sourceQuote = text;
  const before = structuredClone(report);
  const data = buildWorkspace(report, (s, q) => [
    { start: s.indexOf(q[0]), end: s.indexOf(q[0]) + q[0].length },
  ]);
  assert.equal(getEvidence(data, "indemnity").sourceText, "defend Customer");
  assert.deepEqual(report, before);
});

test("Groq session preserves the AI decision and narrows its full-section quote", async () => {
  const { session } = require("../src/groq");
  const text = "1. Payment is Net 15.";
  const stages = [];
  const model = session(async ({ stage, ids }) => {
    stages.push(stage);
    const rows = Object.fromEntries(ids.map((id) => [id, { ref: "" }]));
    rows.payment = {
      extraction: { ref: "§1" },
      analysis: {
        quote: text,
        status: "Deviation",
        confidence: "High",
        human: "yes",
        propose: "yes",
        why: "Deadline below policy minimum.",
        risk: "Moderate",
        basis: "Net 15",
      },
      redlines: {
        quote: text,
        edit: "1. Payment is Net 30.",
        resolution: "Extends payment period.",
      },
    }[stage];
    return { rows, model: "fixture", sources: { payment: "GroqCloud" } };
  });
  const report = { ...(await review(text, model)), text };
  const data = buildWorkspace(report, noQuote);
  assert.deepEqual(stages, ["extraction", "analysis", "redlines"]);
  assert.equal(getEvidence(data, "payment").sourceText, "Net 15");
  assert.equal(
    data.findings.find((f) => f.id === "payment").description,
    "Deadline below policy minimum.",
  );
  assert.equal(
    report.findings.find((f) => f.id === "payment").edit,
    "1. Payment is Net 30.",
  );
});
