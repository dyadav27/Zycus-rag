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
    assert.ok(!result.localFallback, "AI unavailable for at least one stage");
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
