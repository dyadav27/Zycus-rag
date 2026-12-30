const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    await page.goto("http://127.0.0.1:4317");
    await page.waitForSelector("#provider");
    assert.equal(await page.inputValue("#provider"), "groq");
    await page.setInputFiles("input[type=file]", "data/sample.txt");
    await page.fill("#vendor", "Northwind");
    await page.waitForFunction(() => document.querySelector("#name").value);
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith("/review"), {
        timeout: 1420000,
      }),
      page.click("[data-action=analyse]"),
    ]);
    assert.ok(res.ok(), "Review returned HTTP " + res.status());
    await page.waitForSelector(".queue");
    const result = await page.evaluate(() => JSON.parse(localStorage.review));
    console.log(result.stages.map((s) => [s.stage, s.state]));
    if (result.localFallback) {
      const local = result.stages.filter((s) => s.state === "Local fallback");
      assert.ok(local.length);
      console.log(
        "Fallback stages and retry seconds",
        local.map((s) => [s.stage, s.retryAfter || 0]),
      );
      const payment = result.findings.find((f) => f.id === "payment");
      assert.equal(payment.focus?.text, "15 days");
      assert.match(payment.edit, /30 days/);
      assert.equal(
        result.text.slice(payment.focus.start, payment.focus.end),
        "15 days",
      );
      assert.ok(
        process.argv.includes("--allow-fallback"),
        "Live generation unavailable. Fallback verified.",
      );
      console.log(
        "Degraded workflow passed. Live generation remains unverified.",
      );
      return;
    }
    await page.waitForSelector(".queue");
    assert.match(await page.innerText("#mode"), /GroqCloud/);
    await page.click('nav [data-action="4"]');
    await page
      .locator("#lens")
      .getByRole("button", { name: /Findings/ })
      .click();
    await page
      .locator('[data-finding="payment"]')
      .getByText("Inspect Source")
      .click();
    assert.equal(
      await page.locator("#lens dialog mark").textContent(),
      "15 days",
    );
    assert.deepEqual(
      [...new Set(result.stages.map((s) => s.stage))],
      ["extraction", "analysis", "redlines"],
    );
    assert.equal(result.findings.filter((f) => f.edit).length, 5);
    assert.equal(
      result.findings.find((f) => f.id === "cap").status,
      "Compliant",
    );
    assert.equal(
      result.findings.find((f) => f.id === "law").status,
      "Deviation",
    );
    assert.equal(
      result.findings.find((f) => f.id === "damages").status,
      "Policy gap",
    );
    console.log("Live UI passed");
  } finally {
    await browser.close();
  }
})();
