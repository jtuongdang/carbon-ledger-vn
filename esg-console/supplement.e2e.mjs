import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { env } from "../tests/mfa.mjs";
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1230, height: 800 },
  });
  page.setDefaultTimeout(8500);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(process.env.UI);
  await page.fill("[name=name]", "editor");
  await page.fill("[name=password]", env.EDITOR_PASS);
  await page.locator(".login .primary").click();
  await page.locator(".home").waitFor();
  await page
    .getByRole("button", { name: "Kiểm kê mở rộng", exact: true })
    .click();
  const root = page.locator(".supplement");
  const press = (name) =>
    root.getByRole("button", { name, exact: true }).click();
  const input = (name) => root.locator("[name=" + name + "]");
  await input("kind").selectOption("DIRECT");
  const date = await input("date").inputValue();
  await press("Kết nối");
  const demo = readFileSync(
    "docs/desktop/mau-noi-bo-2026.tsv",
    "utf8",
  ).replaceAll("2026-01-10", date);
  await root.locator("input[type=file]").setInputFiles({
    name: "sample.tsv",
    mimeType: "text/tab-separated-values",
    buffer: Buffer.from(demo),
  });
  await root.getByText("QA-001").waitFor();
  await press("Báo cáo");
  await root.getByText("0.6", { exact: true }).waitFor();
  await root.getByText("0.15", { exact: true }).waitFor();
  await press("Số dư 2");
  await root.getByRole("cell", { name: "22", exact: true }).first().waitFor();
  await press("CBAM 1");
  await root.getByRole("cell", { name: "0.8", exact: true }).waitFor();
  await press("Nhập liệu");
  await press("Trang cuối");
  await root.getByText("QA-052", { exact: true }).waitFor();
  await root.getByRole("button", { name: "QA-052", exact: true }).click();
  await root.locator("dialog[open]").getByText("Ranh giới giả định").waitFor();
  await page.keyboard.press("Escape");
  await root.getByLabel("Lọc nghiệp vụ").selectOption("DIRECT");
  assert.equal(await root.locator(".ext-table tbody tr").count(), 3);
  console.log("PASS desktop bulk import of 52-row local example");
  await page.reload();
  await page.locator(".home").waitFor();
  await page
    .getByRole("button", { name: "Kiểm kê mở rộng", exact: true })
    .click();
  await input("kind").selectOption("DIRECT");
  await input("name").fill("Nước thải công nghiệp");
  await input("quantity").fill("123,45");
  await input("reference").fill("QT/01");
  await input("unit").fill("m3");
  await input("factor").fill("0,052");
  await input("basis").fill("QA nội bộ");
  await press("Thêm dòng");
  await page
    .getByRole("button", { name: "Trang chủ", exact: true })
    .first()
    .click();
  await page
    .getByRole("button", { name: "Kiểm kê mở rộng", exact: true })
    .first()
    .click();
  await root.getByText("QT/01").waitFor();
  await page.keyboard.press("Control+F4");
  await root.getByText("QT/01").waitFor();
  await press("Tính thử");
  await root.getByText("0.0064194").first().waitFor();
  await press("Nhập liệu");
  await press("Thêm mới");
  await input("kind").selectOption("ESG");
  await input("code").selectOption("ENERGY");
  await press("Kết nối");
  await press("Cấu hình và hệ số");
  await root.getByText("Chỉ dùng trên máy").waitFor();
  await press("Nhập tệp");
  await root.locator("input[type=file]").setInputFiles({
    name: "misa.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Ngày hạch toán;Số chứng từ;Diễn giải;Số lượng;ĐVT\n" +
        date +
        ";MISA-001;Điện mua;4.76;MWh",
    ),
  });
  await root.getByText("MISA-001").waitFor();
  await root
    .getByPlaceholder("Lý do lưu hoặc quyết định")
    .fill("Kiểm tra số liệu");
  await press("Lưu nháp");
  await root.getByText(/Nháp v1/).waitFor();
  await page.reload();
  await page.locator(".home").waitFor();
  await page
    .getByRole("button", { name: "Kiểm kê mở rộng", exact: true })
    .click();
  await root.getByText("MISA-001").waitFor();
  for (const width of [1440, 1230, 980]) {
    await page.setViewportSize({ width, height: width === 980 ? 660 : 800 });
    assert(await root.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
    assert.equal(
      await root
        .locator(".ext-body")
        .evaluate((e) => e.scrollHeight <= e.clientHeight + 1),
      true,
    );
  }
  await page.screenshot({ path: ".native/supplement150.png" });
  await press("Báo cáo");
  await press("ESG 1");
  await root.getByText("4.76 MWh").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS supplement desktop, decimal input, MISA CSV, preview, persistence, ESG summary and three window sizes",
  );
} finally {
  await browser.close();
}
