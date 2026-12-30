const test = require("node:test");
const assert = require("node:assert/strict");
const { review } = require("../src/review-core");
const { reviewCue } = require("../src/review-cues");
test("CUAD-style phrasing is evidence for review only", async () => {
  for (const text of [
    "This agreement may be terminated at any time by the licensee.",
    "Supplier may terminate this agreement upon three (3) months written notice.",
    "Provider may cancel this agreement at any time.",
  ]) {
    const r = await review("1. " + text, null, [], "test.txt");
    const f = r.findings.find((f) => f.id === "termination");
    assert.equal(f.ref, "§1");
    assert.equal(f.status, "Ambiguous");
    assert.ok(f.blocked);
    assert.equal(f.edit, "");
    assert.deepEqual(f.alternatives, []);
  }
});
test("mutual agreement, breach, and nonrenewal cannot supply a discretionary right", () => {
  for (const condition of [
    "upon mutual written agreement",
    "if the licensee defaults",
    "at the expiration of its term",
    'for "Cause"',
    "with cause",
    "upon insolvency",
  ]) {
    assert.equal(
      reviewCue(
        "termination",
        "It may be terminated by either party " + condition + ".",
      ),
      false,
    );
  }
});
