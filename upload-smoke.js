const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const server = require("./server");

(async () => {
  const folder = fs.mkdtempSync(
    path.join(require("node:os").tmpdir(), "agreement-"),
  );
  let browser;
  try {
    execFileSync(process.env.PYTHON_BIN || "python", [
      "test/agreement.py",
      folder,
    ]);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const errors = [];
    for (const ext of ["docx", "pdf", "txt"]) {
      const page = await browser.newPage();
      page.setDefaultTimeout(8000);
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto("http://127.0.0.1:" + server.address().port);
      await page.selectOption("#provider", "demo");
      const name = "contract." + ext;
      await page.setInputFiles("input[type=file]", path.join(folder, name));
      await page.fill("#vendor", "Northwind");
      const response = page.waitForResponse((r) => r.url().endsWith("/review"));
      await page.click('[data-action="analyse"]');
      assert.equal((await response).status(), 200);
      await page.waitForSelector(".queue");
      const result = await page.evaluate(() => JSON.parse(localStorage.review));
      assert.equal(result.clauses?.length, 8, result.error);
      const refs = {
        payment: 2,
        law: 6,
        cap: 3,
        damages: 3,
        indemnity: 4,
        data: 5,
        renewal: 1,
        termination: 1,
      };
      assert.equal(result.findings.length, 8);
      for (const f of result.findings) {
        assert.equal(f.ref, "§" + refs[f.id]);
        const [source] = f.sourceMatches;
        assert.equal(source.sourceName, name);
        assert.equal(
          result.text.slice(source.offset, source.offset + source.text.length),
          source.text,
        );
        assert.deepEqual(source.pages, [
          ext === "pdf" && refs[f.id] >= 5 ? 2 : 1,
        ]);
        if (f.quote) assert.ok(source.text.includes(f.quote));
      }
      await page.click('nav [data-action="4"]');
      const lens = page.locator("#lens");
      await lens
        .getByPlaceholder("Search text, title or section")
        .fill("invoiced amounts");
      await lens.getByText("View Evidence").click();
      assert.equal(await lens.locator("dialog mark").textContent(), "15 days");
      await page.keyboard.press("Escape");
      await lens.locator("dialog").waitFor({ state: "detached" });
      await page.click('nav [data-action="1"]');
      const payment = result.findings.find((f) => f.id === "payment");
      assert.equal(payment.status, "Deviation");
      // Simulate model evidence with line wrapping different from the parser text.
      await page.evaluate(() => {
        const saved = JSON.parse(localStorage.review);
        const finding = saved.findings.find((f) => f.id === "payment");
        finding.quote = finding.quote.replace(/\s+/g, "\n");
        finding.sourceQuote =
          "Late payments shall accrue interest at 2% per month.";
        localStorage.setItem("review", JSON.stringify(saved));
      });
      await page.reload();
      await page
        .locator(".row")
        .filter({ hasText: "Payment terms" })
        .first()
        .click();
      const highlighted = await page
        .locator("mark.source-match")
        .allTextContents();
      assert.equal(
        highlighted.length,
        2,
        "both distinct evidence passages should be highlighted",
      );
      assert.equal(highlighted[0], "15 days");
      assert.match(highlighted[1], /Late payments/);
      assert.ok(highlighted.every((text) => !text.includes("\n")));
      assert.match(await page.textContent("#diff del"), /15/);
      assert.match(await page.textContent("#diff ins"), /30/);
      assert.equal(await page.inputValue("#draft"), payment.edit);
      console.log(
        name,
        "8 sections, 8 references, payment highlight and redline passed",
      );
      // Exercise the real bridge separately without sending text to a provider.
      const vector = await require("./src/review").review(
        result.text,
        async (_, input, ids) =>
          Object.fromEntries(ids.map((id) => [id, { quote: "" }])),
        result.pages,
        name,
      );
      assert.ok(vector.rag.available, vector.rag.reason);
      for (const [id, number] of Object.entries(refs)) {
        const hits = vector.rag.topics[id];
        assert.deepEqual(
          hits.map((hit) => hit.sourceRef),
          ["§" + number],
          id,
        );
        assert.equal(hits[0].sourceName, name);
        assert.equal(hits[0].pages, ext === "pdf" && number >= 5 ? "2" : "1");
      }
      console.log(name, "8/8 vector shortlists and page references passed");
      await page.close();
    }
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("http://127.0.0.1:" + server.address().port);
    await page.selectOption("#provider", "demo");
    await page.setInputFiles("input[type=file]", "test/liability.txt");
    await page.fill("#vendor", "Example");
    await page.click('[data-action="analyse"]');
    await page.getByText("Explore in Contract Lens").click();
    const lens = page.locator("#lens");
    await lens.getByRole("button", { name: "Deviation", exact: true }).click();
    await lens
      .getByRole("button", { name: "Liability cap", exact: true })
      .click();
    assert.equal(
      await lens.locator("dialog mark").textContent(),
      "eighteen (18) months",
    );
    await page.keyboard.press("Escape");
    await lens
      .getByRole("button", { name: "Consequential damages", exact: true })
      .click();
    assert.doesNotMatch(await lens.locator("dialog mark").textContent(), /18/);
    await page.keyboard.press("Escape");
    await lens.getByRole("button", { name: /Findings \(/ }).click();
    await lens
      .getByText("eighteen (18) months", { exact: false })
      .first()
      .waitFor();
    await lens
      .locator('[data-finding="cap"]')
      .getByText("Inspect Source")
      .click();
    assert.equal(
      await lens.locator("dialog mark").textContent(),
      "eighteen (18) months",
    );
    await lens.getByText("View in full document").click();
    await lens.getByText("Show excerpt").waitFor();
    assert.equal(
      await lens.locator("dialog mark").textContent(),
      "eighteen (18) months",
    );
    assert.ok(
      (
        await lens
          .locator("dialog mark")
          .evaluate((el) => el.parentElement.textContent)
      ).startsWith("3. Payment"),
    );
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 850 });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      assert.ok(
        await lens
          .locator("dialog")
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
      );
    }
    await lens.getByText("Review Liability cap", { exact: false }).click();
    await page.getByText("Inspect §9 in Contract Lens").click();
    assert.equal(
      await lens.locator("dialog mark").textContent(),
      "eighteen (18) months",
    );
    await page.keyboard.press("Escape");
    const original = await page.evaluate(
      () => JSON.parse(localStorage.review).text,
    );
    assert.deepEqual(
      await page.locator("mark.source-match").allTextContents(),
      ["eighteen (18) months"],
    );
    assert.match(await page.innerText("blockquote"), /consequential damages/);
    assert.equal(await page.inputValue("#draft"), "twelve (12) months");
    await page.click('[data-action="Accepted"]');
    const [draft] = await Promise.all([
      page.waitForEvent("download"),
      page.click('[data-action="draft"]'),
    ]);
    const exported = fs.readFileSync(await draft.path(), "utf8");
    assert.ok(
      exported.endsWith(
        original.replace("eighteen (18) months", "twelve (12) months"),
      ),
    );
    assert.deepEqual(errors, []);
    console.log("§9 duration highlight and single-change export passed");
  } finally {
    await browser?.close();
    server.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
})();
