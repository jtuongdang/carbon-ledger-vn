import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const secrets = Object.fromEntries(
  readFileSync(".env", "utf8")
    .trim()
    .split("\n")
    .map((line) => line.split("=")),
);
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(process.env.UI || "http://127.0.0.1:5176");
  await page.locator("[name=name]").waitFor();
  await page.screenshot({ path: "/tmp/carbon-login.png" });
  await page.fill("[name=name]", "hse");
  await page.fill("[name=password]", secrets.HSE_PASS);
  await page.locator(".login button[type=submit]").click();
  await page.locator(".home").waitFor();
  await page.locator(".ov-stats strong").first().waitFor();
  assert.equal(await page.locator(".ov-body td span").count(), 24);
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    const text = "Đường bộ · Thẩm định · Tỷ lệ";
    return (await document.fonts.load('14px "Inter Variable"', text)).map(
      (f) => f.status,
    );
  });
  assert(loaded.length > 0 && loaded.every((x) => x === "loaded"));
  assert(
    await page.evaluate(() =>
      document.fonts.check(
        '14px "Inter Variable"',
        "Đường bộ · Thẩm định · Tỷ lệ",
      ),
    ),
  );
  await page.screenshot({ path: ".native/home.png" });
  await page.setViewportSize({ width: 980, height: 660 });
  await page.screenshot({ path: ".native/compact.png" });
  await page.locator("#references").click();
  await page.locator("dialog[open] tbody tr").first().waitFor();
  await page.screenshot({ path: ".native/catalog.png" });
  await page.keyboard.press("Escape");
  await page.locator(".ov-stats button").nth(1).click();
  await page.locator("#view-2").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS phase 5: desktop overview, monthly coverage, keyboard workspace and navigation",
  );
} finally {
  await browser.close();
}
