const test = require("node:test");
const a = require("node:assert/strict");
const fs = require("node:fs");
const JSZip = require("jszip");
const { document } = require("../src/parser");
const { review } = require("../src/review");
const { wordRedlines, proposedChanges } = require("../lens/redlines");
const sample = fs.readFileSync("data/sample.txt", "utf8").trim();

test("pack isolates the agreement and flags conflicting directions without leaking the notes", async () => {
  const raw = [
    "Liability cap must not exceed 12 months of fees.",
    "3. Sample counterparty-proposed contract",
    sample,
    "4. What your agent should catch",
    "Liability cap is 3 months, not the 12-month minimum.",
    "PRIVATE KEY NOTES",
  ].join("\n");
  const doc = await document("pack.txt", Buffer.from(raw));
  a.equal(doc.text, sample);
  a.ok(doc.capConflict);
  const result = await review(doc.text, null, doc.pages, "pack.txt", {
    capConflict: doc.capConflict,
  });
  a.ok(!JSON.stringify(result).includes("PRIVATE KEY NOTES"));
  const get = (id) => result.findings.find((f) => f.id === id);
  a.ok(get("cap").conflict && get("cap").escalate && !get("cap").edit);
  a.equal(get("cap").focus.value, 3);
  a.equal(get("law").status, "Deviation");
  a.ok(get("law").escalate && !get("law").edit);
  a.match(get("data").secondaryEvidence, /improve/);
  a.equal(result.findings.filter((f) => f.edit).length, 5);
});

test("Word proposals respect decisions, source checks and XML escaping", async () => {
  const r = { ...(await review(sample)), text: sample, decisions: {} };
  a.equal(proposedChanges(r).length, 5);
  r.decisions.payment = {
    state: "Accepted",
    edit: "Pay within 40 days & confirm <receipt>.",
  };
  r.decisions.termination = { state: "Rejected" };
  r.decisions.data = { state: "Escalated" };
  const blob = await wordRedlines(r);
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const xml = await zip.file("word/document.xml").async("string");
  a.equal((xml.match(/<w:ins /g) || []).length, 3);
  a.equal((xml.match(/<w:del /g) || []).length, 3);
  a.match(xml, /40 days &amp; confirm &lt;receipt&gt;/);
  a.match(xml, /7 days' written notice/);
  a.match(xml, /owned by Vendor/);
  r.findings.find((f) => f.id === "payment").sourceMatches[0].offset++;
  a.throws(() => proposedChanges(r), /Cannot verify/);
});

for (const ext of ["txt", "docx", "pdf"])
  test(
    "Orchard Cloud " +
      ext +
      " keeps ownership and unrelated deadlines separate",
    async () => {
      const name = "Test-contracts/Orchard-Cloud." + ext;
      const { text, pages } = await document(name, fs.readFileSync(name));
      const r = await review(text, null, pages, name);
      a.equal(r.clauses.length, 11);
      a.equal(r.findings.find((f) => f.id === "data").status, "Compliant");
      a.deepEqual(
        r.findings
          .filter((f) => f.edit)
          .map((f) => f.ref)
          .sort(),
        ["§3", "§6", "§9"],
      );
      const cap = r.findings.find((f) => f.id === "cap");
      a.equal(cap.focus.value, 24);
      if (ext === "pdf") a.deepEqual(cap.sourceMatches[0].pages, [2]);
    },
  );
