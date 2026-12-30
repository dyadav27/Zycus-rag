const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const JSZip = require("jszip");
const server = require("./server");
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const page = await browser.newPage({
      viewport: { width: 1380, height: 920 },
    });
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", async (d) => {
      console.log(d.message());
      errors.push(d.message());
      await d.dismiss();
    });
    let posts = 0;
    page.on("request", (r) => {
      if (r.method() === "POST") posts++;
    });
    await page.goto("http://127.0.0.1:" + server.address().port);
    const click = (k) => page.click('[data-action="' + k + '"]');
    const file = process.env.TEST_DOCX || "Test-contracts/Orchard-Cloud.docx";
    async function upload(custom = false) {
      await page.selectOption("#provider", "demo");
      await page.setInputFiles(".drop input", file);
      await page.fill("#vendor", "Orchard");
      if (custom) {
        await page.click("#book-name");
        const [chooser] = await Promise.all([
          page.waitForEvent("filechooser"),
          click("book"),
        ]);
        await chooser.setFiles("public/playbook.json");
        await page.waitForFunction(() =>
          document.querySelector("#book-name").textContent.includes("Custom"),
        );
      }
      await click("analyse");
      await page.waitForSelector(".queue");
    }
    const download = async (key) =>
      (await Promise.all([page.waitForEvent("download"), click(key)]))[0];
    await upload(true);
    const data = await page.evaluate(() => JSON.parse(localStorage.review));
    assert.equal(data.thresholds.paymentDays, 45);
    const word = await download("word");
    assert.equal(word.suggestedFilename(), "original-redlines.docx");
    const original = await JSZip.loadAsync(fs.readFileSync(file));
    const revised = await JSZip.loadAsync(fs.readFileSync(await word.path()));
    for (const part of Object.keys(original.files)) {
      if (part === "word/document.xml" || original.files[part].dir) continue;
      assert.ok(
        (await original.file(part).async("nodebuffer")).equals(
          await revised.file(part).async("nodebuffer"),
        ),
        part,
      );
    }
    const xml = await revised.file("word/document.xml").async("string");
    assert.match(xml, /<w:ins /);
    assert.match(xml, /<w:del /);
    if (process.env.TEST_OUTPUT) await word.saveAs(process.env.TEST_OUTPUT);
    if (process.env.TEST_DOCX) return;
    await click("f4");
    assert.equal(await page.textContent("#current-clause mark"), "20 days");
    await click("option1");
    assert.match(await page.inputValue("#draft"), /60 days/);
    if (process.env.UPDATE_SCREENSHOTS === "1")
      await page.screenshot({ path: "docs/split-review.png", fullPage: true });
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        "overflow " + width,
      );
    }
    await click("Accepted");
    await click("5");
    await page.waitForSelector("#comparison table");
    assert.match(
      await page
        .locator("#comparison tr")
        .filter({ hasText: "Payment terms" })
        .innerText(),
      /Deviation\s+Compliant/,
    );
    await click("6");
    await page.fill("#question input", "What is the payment period?");
    await page.press("#question input", "Enter");
    assert.match(await page.innerText("#answers"), /20 days/);
    await page.fill("#question input", "Where is the submarine?");
    await page.press("#question input", "Enter");
    assert.match(await page.innerText("#answers"), /No supported/);
    const report = await download("executive");
    assert.match(
      fs.readFileSync(await report.path(), "utf8"),
      /Before and after/,
    );
    await click("0");
    await upload(true);
    assert.equal(posts, 1);
    assert.match(await page.innerText("main"), /Reused the saved/);
    await click("0");
    await upload(false);
    assert.equal(posts, 2);
    assert.deepEqual(errors, []);
    console.log(
      "Original DOCX, thresholds, alternative, phone layout, reassessment, Q&A, report and cache passed",
    );
  } finally {
    await browser.close();
    server.close();
  }
})();
