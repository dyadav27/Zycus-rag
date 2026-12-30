const { readFileSync } = require("node:fs");
const { document: parse } = require("./src/parser");
const { review } = require("./src/review");
const corpus = JSON.parse(
  readFileSync(process.argv[2] || ".rag/CUAD.json", "utf8"),
);
const labels = {
  law: "Governing Law",
  cap: "Cap On Liability",
  termination: "Termination For Convenience",
  renewal: "Renewal Term",
};
const results = Object.fromEntries(
  Object.keys(labels).map((k) => [k, { tp: 0, fp: 0, fn: 0, located: 0 }]),
);
const normalize = (s) => s.toLowerCase().replace(/\s+/g, " ").trim();
(async () => {
  let oversized = 0,
    rejected = 0,
    total = 0,
    long = 0;
  const split = process.argv[3] || "all";
  const rows =
    split === "validation"
      ? corpus.data.slice(357)
      : split === "development"
        ? corpus.data.slice(0, 357)
        : corpus.data;
  for (const record of rows) {
    const { context, qas } = record.paragraphs[0];
    if (context.trim().length > 60000) {
      oversized++;
      continue;
    }
    let report;
    try {
      const { text, pages } = await parse("cuad.txt", Buffer.from(context));
      report = await review(text, null, pages, "cuad.txt");
    } catch (e) {
      rejected++;
      continue;
    }
    total++;
    if (report.clauses.some((c) => c.text.length > 5000)) long++;
    for (const [id, label] of Object.entries(labels)) {
      const gold = qas
        .find((q) => q.id.endsWith("__" + label))
        .answers.map((a) => normalize(a.text))
        .filter(Boolean);
      const hit = report.findings.find((f) => f.id === id);
      const r = results[id];
      if (hit?.found) {
        if (gold.length) {
          r.tp++;
          if (
            hit.sourceMatches.some((m) =>
              gold.some((g) => normalize(m.text).includes(g)),
            )
          )
            r.located++;
        } else r.fp++;
      } else if (gold.length) r.fn++;
    }
  }
  console.log({ total, oversized, rejected, long });
  for (const r of Object.values(results)) {
    r.precision = (r.tp / (r.tp + r.fp)).toFixed(3);
    r.recall = (r.tp / (r.tp + r.fn)).toFixed(3);
  }
  console.table(results);
})();
