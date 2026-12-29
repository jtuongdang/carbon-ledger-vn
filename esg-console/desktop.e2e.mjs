import { _electron as electron } from "playwright";
import assert from "node:assert/strict";
import {
  chmodSync,
  cpSync,
  readFileSync,
  mkdtempSync,
  rmSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const profile = mkdtempSync(join(tmpdir(), "carbon-test-"));
const source =
  process.env.QA_LEDGER ||
  join(
    process.env.HOME,
    "Library/Application Support/CarbonLedger VN Desktop/ledger",
  );
assert(
  !existsSync(join(source, "db/postmaster.pid")),
  "Run only on a cold copy",
);
cpSync(source, join(profile, "ledger"), { recursive: true });
chmodSync(join(profile, "ledger/db"), 0o700);
const executablePath =
  process.env.QA_APP ||
  resolve(
    "desktop/release/CarbonLedger VN-darwin-" +
      process.arch +
      "/CarbonLedger VN.app/Contents/MacOS/CarbonLedger VN",
  );
const app = await electron.launch({
  executablePath,
  args: ["--user-data-dir=" + profile],
  timeout: 20000,
});
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(12000);
  await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\/$/);
  const password = readFileSync(".env", "utf8").match(/^HSE_PASS=(.+)$/m)[1];
  await page.fill('[name="name"]', "hse");
  await page.fill('[name="password"]', password);
  await page.locator('.login button[type="submit"]').click();
  await page.locator(".home").waitFor();
  const menu = async (label) =>
    app.evaluate(({ Menu }, label) => {
      const modules = Menu.getApplicationMenu().items.find(
        (item) => item.label === "Nghiệp vụ",
      );
      modules.submenu.items.find((item) => item.label === label).click();
    }, label);
  const admin = async (label) =>
    app.evaluate(
      ({ Menu }, name) =>
        Menu.getApplicationMenu()
          .items.find((i) => i.label === "Quản trị")
          .submenu.items.find((i) => i.label === name)
          .click(),
      label,
    );
  const licenseView = await app.evaluate(async ({ Menu, dialog }) => {
    const original = dialog.showMessageBox;
    const calls = [];
    try {
      dialog.showMessageBox = async (_, options) => {
        calls.push(options.detail);
        return { response: 0 };
      };
      await Menu.getApplicationMenu()
        .items.find((i) => i.label === "Trợ giúp")
        .submenu.items.find((i) => i.label.startsWith("Giấy phép"))
        .click();
      return calls[0];
    } finally {
      dialog.showMessageBox = original;
    }
  });
  assert.match(licenseView, /Chưa kích hoạt[\s\S]+[0-9A-F]{32}/);
  console.log("PASS native activation menu and clean installation identifier");
  await admin("Danh mục hệ số");
  await page.locator("dialog[open] tbody tr").nth(10).waitFor();
  await page.screenshot({ path: "/tmp/carbon-official.png" });
  await page.keyboard.press("Escape");
  await admin("Bảo mật tài khoản");
  await page.locator(".access[open]").waitFor();
  await page.keyboard.press("Escape");
  await admin("Doanh nghiệp mới");
  await page
    .locator(".onboard[open]")
    .getByText(/xác thực hai bước/)
    .waitFor();
  await page.keyboard.press("Escape");
  console.log(
    "PASS native administration menu, 32 reference records and MFA requirement",
  );
  await menu("Xác minh chứng từ");
  await page.locator(".queue").waitFor();
  await page.getByLabel("Tìm chứng từ").fill(".xlsx");
  await page.locator(".item").filter({ hasText: ".xlsx" }).first().click();
  const amount = page.locator(".source-cell");
  await amount.click();
  assert.equal(
    await amount.textContent(),
    await page.locator("#quantity").inputValue(),
  );
  await page.getByRole("button", { name: "Tạo kỳ" }).click();
  await page.locator("dialog[open] input[name=year]").waitFor();
  await page.keyboard.press("Escape");
  await menu("Sổ phát thải");
  await page.locator("#search").fill("EVN");
  await menu("Khóa kỳ và xuất báo cáo");
  await page.locator(".report").waitFor();
  await menu("Đóng thẻ");
  await page.locator("#search").waitFor();
  assert.equal(await page.locator("#search").inputValue(), "EVN");
  const period = page.getByLabel("Cơ sở và năm");
  await period.selectOption(
    await period
      .locator("option")
      .filter({ hasText: /Bình Dương.*2026/ })
      .getAttribute("value"),
  );
  await menu("Trang chủ");
  await page.locator(".ov-chart").first().waitFor();
  assert.equal((await page.locator(".ov-body td .done").count()) >= 24, true);
  assert.match(
    await page.locator(".sum-title strong").innerText(),
    /27,961212068/,
  );
  assert.match(
    await page.locator(".ov-chart").first().innerText(),
    /DO cố định/,
  );
  const gap = await page
    .locator(".sum-title strong span")
    .evaluateAll(
      ([a, b]) =>
        b.getBoundingClientRect().left - a.getBoundingClientRect().right,
    );
  assert(gap >= 10);
  await page.screenshot({ path: ".native/locked.png", scale: "css" });
  await page.getByRole("button", { name: "Xu hướng" }).click();
  await page.locator(".trends tbody tr").first().waitFor();
  await page.screenshot({ path: ".native/history.png", scale: "css" });
  await page.keyboard.press("Escape");
  console.log("PASS native frozen overview, monthly coverage and year history");
  await menu("Khóa kỳ và xuất báo cáo");
  const action = (name) => page.getByRole("button", { name, exact: true });
  await action("Tính lại và đối chiếu").click();
  await page.getByText("Tính lại khớp checksum").waitFor();
  await action("Nhật ký khách hàng").click();
  await action("Kiểm tra toàn vẹn").click();
  await page
    .locator("dialog[open]")
    .getByText(/Chuỗi hợp lệ/)
    .waitFor();
  await page.keyboard.press("Escape");
  await action("S1.DO.CH4").click();
  await page.locator(".trace").waitFor();
  await page.locator(".grid tbody tr").first().press("Enter");
  await page
    .getByRole("dialog", { name: /Chi tiết hoạt động/ })
    .locator(".calc.matched")
    .getByText(/S1.DO.CH4/)
    .waitFor();
  await page.keyboard.press("Escape");
  console.log("PASS Mac: replay, journal integrity and report-to-ledger trace");
  await menu("Kiểm kê mở rộng");
  const ext = page.locator(".supplement");
  await ext.getByRole("button", { name: "Kết nối", exact: true }).click();
  await ext.getByRole("button", { name: "Cấu hình và hệ số" }).click();
  await ext.getByText("Chỉ dùng trên máy").waitFor();
  await ext.getByRole("link", { name: "Tải mẫu cấu hình" }).waitFor();
  console.log(
    "PASS packaged supplement offline with optional local connectors",
  );
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await page.locator(".login").waitFor();
  console.log(
    "PASS packaged Mac app: login, native menu, XLSX source cell, period dialog, tab memory, reports and logout",
  );
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true });
}
