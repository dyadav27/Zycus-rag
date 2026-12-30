const { test } = require("node:test"),
  a = require("node:assert/strict");
const { parse } = require("../src/parser"),
  { review, validate } = require("../src/review");
const sample = require("fs").readFileSync("data/sample.txt", "utf8");
const get = async (id, s = sample) =>
  (await review(s)).findings.find((f) => f.id === id);
test("7 rules and 8 sections", async () => {
  const r = await review(sample);
  a.equal(r.clauses.length, 8);
  a.equal(r.findings.filter((f) => f.policy).length, 7);
  a.equal(r.unmapped.length, 2);
});
for (const [id, pattern] of Object.entries({
  termination: /7 days/,
  renewal: /10 days/,
  payment: /15 days/,
  data: /owned by Vendor/,
  indemnity: /no indemnification/,
})) {
  test(id, async () => {
    const f = await get(id);
    a.equal(f.status, "Deviation");
    a.match(f.quote, pattern);
    a.ok(validate(sample, f));
    a.ok(!validate(sample, { ...f, edit: "arbitrary" }));
    if (!["data", "indemnity"].includes(id)) a.match(f.edit, /30 days/);
    if (id === "payment") a.ok(f.escalate);
    if (id === "renewal") a.match(f.why, /unconfirmed/);
  });
}
for (const [id, p] of Object.entries({
  law: /actual jurisdiction/,
  damages: /No rule/,
}))
  test(id, async () => {
    const f = await get(id);
    a.equal(f.confidence, "Low");
    a.match(f.why, p);
    a.ok(f.escalate && !f.edit);
    a.equal(f.status, id === "damages" ? "Policy gap" : "Ambiguous");
  });
test("liability cap applies a 12-month ceiling", async () => {
  const compliant = await get("cap");
  a.equal(compliant.status, "Compliant");
  a.match(compliant.why, /3 months is within the 12-month ceiling/);
  a.ok(!compliant.edit && !compliant.escalate);
  const above = await get("cap", sample.replace("THREE (3) MONTHS", "TWENTY-FOUR (24) MONTHS"));
  a.equal(above.status, "Deviation");
  a.equal(above.edit, "TWELVE (12) MONTHS");
  a.ok(validate(sample.replace("THREE (3) MONTHS", "TWENTY-FOUR (24) MONTHS"), above));
});
test("isolate agreement despite introductory title mention", async () =>
  a.equal(
    await parse(
      "pack.txt",
      Buffer.from(
        "Sample counterparty-proposed contract\nA vendor services agreement example\n" +
          sample +
          "\n4. What your agent should catch\nanswer key",
      ),
    ),
    sample,
  ));
test("invalid uploads", async () => {
  for (const name of ["a.txt", "a.exe", "a.docx", "a.pdf"])
    await a.rejects(parse(name, Buffer.from("bad")));
});
test("missing and compliant", async () => {
  a.equal(
    (await get("payment", sample.replace("15 days", "45 days"))).status,
    "Compliant",
  );
  a.equal((await get("law", "Payment net 45")).status, "Missing");
});
test("model errors and incomplete responses", async () => {
  await a.rejects(review(sample, async () => ({})));
  await a.rejects(
    review(sample, async () => {
      throw Error("timeout");
    }),
  );
});
test("second model stage vetoes ungrounded language", async () => {
  let calls = 0;
  const r = await review(sample, async (_, input, ids) => {
    calls++;
    return Object.fromEntries(
      ids.map((id) => [
        id,
        calls === 1
          ? {
              quote:
                input.clauses[[5, 4, 3, 6, 2, 1, 1, 3][ids.indexOf(id)] - 1]
                  .text,
            }
          : { quote: "fiction", status: "Deviation", edit: "invented" },
      ]),
    );
  });
  a.equal(calls, 2);
  a.ok(r.findings.every((f) => !f.edit));
});


test("ambiguous duplicate matches retain separate source passages and exact quote", async () => {
  const duplicate = sample + "\n\n" +
    "8. Additional indemnification\nVendor shall indemnify Customer against third-party claims.";
  const f = await get("indemnity", duplicate);
  a.equal(f.status, "Ambiguous");
  a.ok(Array.isArray(f.sourceMatches));
  a.ok(f.sourceMatches.length >= 2);
  a.ok(f.sourceMatches.every((m) => m.text && m.ref));
  a.ok(f.sourceQuote || f.sourceMatches.some((m) => m.text.includes("indemnif")));
  a.equal(f.edit, "");
});

test("source evidence references must resolve to exact original document spans", async () => {
  const f = await get("payment");
  a.ok(validate(sample, f));

  const badOffset = structuredClone(f);
  badOffset.sourceMatches[0].offset += 1;
  a.equal(validate(sample, badOffset), false);

  const badText = structuredClone(f);
  badText.sourceMatches[0].text += " invented";
  a.equal(validate(sample, badText), false);

  const badRef = structuredClone(f);
  badRef.sourceMatches[0].ref = "§999";
  a.equal(validate(sample, badRef), false);

  const badAggregate = structuredClone(f);
  badAggregate.original += " Unsupported passage.";
  a.equal(validate(sample, badAggregate), false);
});

test("every source passage in a multi-match finding is independently traceable", async () => {
  const duplicate = sample + "\n\n" +
    "8. Additional indemnification\nVendor shall indemnify Customer against third-party claims.";
  const f = await get("indemnity", duplicate);
  a.equal(f.status, "Ambiguous");
  a.ok(f.sourceMatches.length >= 2);
  for (const match of f.sourceMatches) {
    a.ok(Number.isInteger(match.offset));
    a.equal(
      duplicate.slice(match.offset, match.offset + match.text.length),
      match.text,
    );
  }
  a.equal(
    f.sourceMatches.map((match) => match.text).join("\n\n"),
    f.original,
  );
  a.equal(
    f.sourceMatches.map((match) => match.ref).join(", "),
    f.ref,
  );
  const tampered = structuredClone(f);
  tampered.sourceMatches[1].offset += 2;
  a.equal(validate(duplicate, tampered), false);
});

test("separate cap, damages and payment evidence in a mixed agreement", async () => {
  const text = require("fs").readFileSync("test/liability.txt", "utf8").trim();
  const { findings } = await review(text);
  const cap = findings.find(f => f.id === "cap");
  a.equal(cap.ref, "§9");
  a.equal(cap.quote, "eighteen (18) months");
  a.equal(cap.edit, "twelve (12) months");
  a.equal(text.slice(cap.focus.start, cap.focus.end), cap.quote);
  a.equal(cap.focus.value, 18);
  a.equal(cap.focus.limit, 12);
  a.equal(findings.find(f => f.id === "payment").ref, "§3");
  a.match(findings.find(f => f.id === "damages").quote, /consequential damages/);
  a.ok(!validate(text, { ...cap, quote: cap.original }));
});

test("each notice or payment period is anchored within its own sentence", async () => {
  const {findings} = await review(sample);
  for (const [id, phrase] of Object.entries({payment:"15 days", renewal:"10 days", termination:"7 days"})) {
    const {focus} = findings.find(f=>f.id===id);
    a.equal(sample.slice(focus.start, focus.end), phrase);
  }
});

test("contradictory or competing cap values must not produce an edit", async () => {
  for (const term of ["eighteen (24) months", "18 months or 24 months"]) {
    const f = await get("cap", "9. Aggregate liability shall not exceed fees paid during the preceding " + term + ".");
    a.equal(f.status, "Ambiguous");
    a.equal(f.edit, "");
    a.equal(f.focus, undefined);
  }
});
