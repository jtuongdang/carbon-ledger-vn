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
  await page.getByLabel("Tìm chứng từ").fill("review-0.xml");
  await page.getByRole("button", { name: "Ghi chú", exact: true }).click();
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
  await page.getByLabel("Tìm chứng từ").fill(".xlsx");
  await page.locator(".item").filter({ hasText: ".xlsx" }).first().click();
  const amount = page.locator(".source-cell");
  await amount.click();
  assert.equal(
    await amount.textContent(),
    await page.locator("#quantity").inputValue(),
  );
  await page.screenshot({ path: "/tmp/carbon-queue.png" });
  await page.getByLabel("Tìm chứng từ").fill(".pdf");
  const pdf = page.locator(".item").filter({ hasText: ".pdf" }).first();
  if (await pdf.count()) {
    await pdf.click();
    await page.locator(".bbox").click();
    if (!(await page.locator("#quantity").isDisabled()))
      await page.waitForFunction(
        () => document.activeElement?.id === "quantity",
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
    await page
      .locator(".page-count")
      .getByText(/36 dòng/)
      .waitFor();
    assert.ok((await page.locator(".grid tbody tr").count()) < 36);
    await page.getByRole("button", { name: "Trang cuối" }).click();
    await page.getByRole("button", { name: "Trang đầu" }).click();
    await page.screenshot({ path: "/tmp/carbon-ledger.png" });
    const row = page.locator(".grid tbody tr").first();
    await row.click();
    const detail = page.getByRole("dialog", { name: /Chi tiết hoạt động/ });
    await detail.getByText("Số lượng gốc", { exact: true }).waitFor();
    await detail
      .getByRole("button", { name: "Phép tính", exact: true })
      .click();
    await detail.locator(".calc").waitFor();
    await detail
      .getByRole("button", { name: "Chứng từ gốc", exact: true })
      .click();
    await detail.getByRole("link", { name: "Tải bản gốc" }).waitFor();
    await page.keyboard.press("Escape");
    await detail.waitFor({ state: "hidden" });
    await page.waitForFunction(() =>
      document.activeElement?.matches(".grid tbody tr"),
    );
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
    await page
      .getByRole("button", { name: "Xem trước & xuất", exact: true })
      .click();
    const preview = page.getByRole("dialog", { name: "Xem trước bản in" });
    await preview.locator(".print-current").waitFor();
    await preview.getByRole("button", { name: "Trang cuối" }).click();
    assert.match(
      await preview.locator(".print-current .sheet-number").innerText(),
      /^[2-9]/,
    );
    for (const [label, suffix] of [
      ["Word", ".docx"],
      ["Excel", ".xlsx"],
    ]) {
      const [result] = await Promise.all([
        page.waitForEvent("download"),
        preview.getByRole("button", { name: label, exact: true }).click(),
      ]);
      assert.ok(result.suggestedFilename().endsWith(suffix));
    }
    await preview.getByRole("button", { name: "PDF", exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await preview.waitFor({ state: "hidden" });
    await page
      .getByRole("button", { name: "Xem trước dự thảo Mẫu số 06", exact: true })
      .click();
    const form = preview.locator(".print-current .mau06-sheet");
    await form.getByText("Mẫu số 06", { exact: true }).waitFor();
    assert.equal(await form.locator(".mau06-identity > div").count(), 2);
    assert.equal(
      await form
        .locator(".mau06-text")
        .first()
        .evaluate((e) => getComputedStyle(e).fontWeight),
      "400",
    );
    assert.deepEqual(
      await form
        .locator("h1, h2, h3, .mau06-text, .mau06-title, .mau06-status")
        .evaluateAll((elements) => [
          ...new Set(elements.map((e) => getComputedStyle(e).color)),
        ]),
      ["rgb(0, 0, 0)"],
    );
    assert.equal(
      await preview.getByText("ĐẠI DIỆN CỦA CƠ SỞ", { exact: true }).count(),
      1,
    );
    const scope = preview.getByLabel("Phạm vi trang", { exact: true });
    await scope.selectOption("custom");
    await preview.getByLabel("Trang in", { exact: true }).fill("0-3");
    assert.ok(
      await preview
        .getByRole("button", { name: "PDF", exact: true })
        .isDisabled(),
    );
    await preview.getByLabel("Trang in", { exact: true }).fill("1, 3");
    await page.emulateMedia({ media: "print" });
    assert.equal(await preview.locator(".print-sheet:visible").count(), 2);
    assert.deepEqual(
      await preview
        .locator(".print-sheet:visible .sheet-number")
        .allTextContents(),
      ["3"],
    );
    for (const text of await preview
      .locator(".print-sheet:visible .print-foot")
      .allTextContents()) {
      assert.match(text, /DỮ LIỆU THỬ/);
      assert.match(text, /TRÍCH TRANG/);
    }
    await page.emulateMedia({ media: "screen" });
    await scope.selectOption("current");
    await preview
      .getByRole("button", { name: "Trang cuối", exact: true })
      .click();
    await page.emulateMedia({ media: "print" });
    assert.equal(await preview.locator(".print-sheet:visible").count(), 1);
    assert.match(
      await preview.locator(".print-sheet:visible .sheet-number").innerText(),
      /^[4-9]/,
    );
    await page.emulateMedia({ media: "screen" });
    await page.keyboard.press("Escape");
    await preview.waitFor({ state: "hidden" });
    console.log(
      "PASS Form 06 preview uses official headings and black text; print media honors page scope",
    );
  }
  assert.deepEqual(errors, []);
  console.log("PASS browser: login, queue, ledger, drilldown, exports, replay");
} finally {
  await browser.close();
}
