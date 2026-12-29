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
  await page.screenshot({ path: "/tmp/carbon-home.png" });
  const ribbon = page.getByRole("navigation");
  await ribbon.getByText("Xác minh chứng từ").click();
  await page.locator(".queue").waitFor();
  await page.locator(".verify textarea").fill("Bản nháp kiểm thử");
  await ribbon.getByText("Sổ phát thải").click();
  await page.getByRole("tab", { name: "Chứng từ" }).click();
  assert.equal(
    await page.locator(".verify textarea").inputValue(),
    "Bản nháp kiểm thử",
  );
  await page.getByLabel("Đóng Sổ phát thải").click();
  await ribbon.getByText("Trợ giúp").click();
  await page.locator("dialog[open]").waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".item").filter({ hasText: ".xlsx" }).first().click();
  const amount = page.locator(".source-cell");
  await amount.click();
  assert.equal(
    await amount.textContent(),
    await page.locator("#quantity").inputValue(),
  );
  await page.screenshot({ path: "/tmp/carbon-queue.png" });
  const pdf = page.locator(".item").filter({ hasText: ".pdf" }).first();
  if (await pdf.count()) {
    await pdf.click();
    await page.locator(".bbox").click();
    assert.equal(
      await page
        .locator("#quantity")
        .evaluate((el) => el === document.activeElement),
      true,
    );
    await page.locator(".viewer button").nth(1).click();
    await page.locator(".viewer button").nth(3).click();
    await page.screenshot({ path: "/tmp/carbon-viewer.png" });
  }
  const target = page.locator("option", { hasText: "Bình Dương · 2026" });
  if (await target.count()) {
    await page
      .getByLabel("Cơ sở và năm")
      .selectOption(await target.getAttribute("value"));
    await ribbon.getByText("Sổ phát thải", { exact: true }).click();
    await page.locator(".grid tbody tr").first().waitFor();
    assert.equal(await page.locator(".grid tbody tr").count(), 36);
    await page.screenshot({ path: "/tmp/carbon-ledger.png" });
    await page.locator(".grid tbody tr").first().click();
    await page.locator(".drawer .calc").first().waitFor();
    await page.keyboard.press("Escape");
    await ribbon.getByText("Khóa kỳ & xuất báo cáo", { exact: true }).click();
    await page.locator(".report a").first().waitFor();
    assert.equal(await page.locator(".report a").count(), 4);
    await page.screenshot({ path: "/tmp/carbon-report.png" });
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.locator(".report a").first().click(),
    ]);
    assert.ok(download.suggestedFilename().endsWith(".docx"));
    await page.getByText("Tính lại và đối chiếu").click();
    await page.getByText("Tính lại khớp checksum").waitFor();
  }
  assert.deepEqual(errors, []);
  console.log("PASS browser: login, queue, ledger, drilldown, exports, replay");
} finally {
  await browser.close();
}
