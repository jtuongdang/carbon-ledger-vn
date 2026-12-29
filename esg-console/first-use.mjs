import { _electron as electron } from "playwright";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { otp } from "../tests/otp.mjs";
const profile = mkdtempSync(join(tmpdir(), "clvn-new-"));
const executablePath =
  process.env.QA_APP ||
  resolve(
    "desktop/release/CarbonLedger VN-darwin-arm64/CarbonLedger VN.app/Contents/MacOS/CarbonLedger VN",
  );
async function run(check) {
  const app = await electron.launch({
    executablePath,
    args: ["--user-data-dir=" + profile],
    env: {
      ...process.env,
      PATH:
        process.platform === "win32"
          ? join(process.env.SystemRoot, "System32")
          : "/usr/bin:/bin:/usr/sbin:/sbin",
    },
    timeout: 30000,
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(25000);
    await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    assert.equal((await fetch(page.url() + "api/health")).status, 403);
    await check(page, app);
  } finally {
    await app.close();
  }
  assert(!existsSync(join(profile, "ledger/db/postmaster.pid")));
}
const password = randomUUID(),
  newPassword = randomUUID();
let key, recovery;
try {
  await run(async (page, app) => {
    const field = (n) => page.locator('[name="' + n + '"]');
    await field("password").fill(password);
    await field("confirm").fill(password);
    await field("auditorPassword").fill(password);
    await page.locator(".login .primary").click();
    await page.getByRole("alert").waitFor();
    await field("auditorPassword").fill(randomUUID());
    await page.locator(".login .primary").click();
    await page.getByText("Thiết lập bảo mật", { exact: true }).click();
    const form = page.locator(".access[open]");
    await form.locator("[name=password]").fill(password);
    await form.locator(".primary").click();
    key = await form.locator("code").innerText();
    await form.locator("[name=newPassword]").fill(newPassword);
    await form.locator("[name=repeat]").fill(newPassword);
    if (Date.now() % 30000 > 27000)
      await new Promise((r) => setTimeout(r, 3100));
    await form.locator("[name=code]").fill(otp(key, -1));
    await form.locator(".primary").click();
    await page.getByText("Tạo doanh nghiệp", { exact: true }).first().waitFor();
    await page.locator("#security").click();
    await form.locator("[name=password]").fill(newPassword);
    page.once("dialog", async (dialog) => {
      await dialog.accept();
    });
    await form.locator("#issueCodes").click();
    await form.locator(".recovery-list").waitFor();
    const codes = await form.locator("code").allTextContents();
    assert.equal(codes.length, 10);
    recovery = codes[0];
    await form.locator(".primary").click();
    const permitted = await app.evaluate(async ({ Menu, dialog }) => {
      const before = dialog.showSaveDialog,
        deny = dialog.showErrorBox;
      let allowed = false;
      try {
        dialog.showSaveDialog = async () => {
          allowed = true;
          return { canceled: true };
        };
        dialog.showErrorBox = () => {
          allowed = false;
        };
        Menu.getApplicationMenu()
          .items.find((i) => i.label === "Quản trị")
          .submenu.items.find((i) => i.label.startsWith("Sao lưu"))
          .click();
        await new Promise((r) => setTimeout(r, 700));
        return allowed;
      } finally {
        dialog.showSaveDialog = before;
        dialog.showErrorBox = deny;
      }
    });
    assert(permitted, "MFA owner can save a backup");
    const inventory = await app.evaluate(async ({ Menu, dialog }) => {
      const show = dialog.showMessageBox,
        deny = dialog.showErrorBox;
      let result;
      try {
        dialog.showMessageBox = async (w, options) => {
          result = options.detail;
          return { response: 0 };
        };
        dialog.showErrorBox = () => {
          result = "denied";
        };
        Menu.getApplicationMenu()
          .items.find((i) => i.label === "Quản trị")
          .submenu.items.find((i) => i.label.startsWith("Kiểm tra kho"))
          .click();
        for (let i = 0; i < 50 && !result; i++)
          await new Promise((r) => setTimeout(r, 100));
        return result;
      } finally {
        dialog.showMessageBox = show;
        dialog.showErrorBox = deny;
      }
    });
    assert.match(inventory, /0 chứng từ và 0 báo cáo/);
    console.log(
      "PASS MFA owner backup permission and native storage verification",
    );
    console.log(
      "PASS empty installation, distinct credentials, MFA and onboarding",
    );
  });
  await run(async (page, app) => {
    await page.locator(".login [name=name]").fill("hse");
    await page.locator(".login [name=password]").fill(newPassword);
    await page.locator(".login .primary").click();
    await page.locator(".login [name=code]").fill(otp(key));
    await page.locator(".login .primary").click();
    await page.locator(".empty .primary").click();
    await page.locator(".onboard[open] [name=companyName]").waitFor();
    await app.evaluate(({ powerMonitor }) => {
      powerMonitor.emit("lock-screen");
    });
    await page.locator(".login [name=name]").waitFor();
    assert.equal(
      await page.evaluate(async () => (await fetch("/api/me")).status),
      401,
    );
    await page.getByRole("button", { name: "Mất thiết bị OTP" }).click();
    await page.locator(".login [name=password]").fill(newPassword);
    await page.locator(".login [name=recovery]").fill(recovery);
    await page.locator(".login .primary").click();
    const replacement = await page.locator(".login code.secret").innerText();
    await page.locator(".login [name=code]").fill(otp(replacement));
    await page.locator(".login .primary").click();
    await page.locator(".empty .primary").waitFor();
    console.log(
      "PASS issue backup codes and replace the OTP device from the login screen",
    );
    console.log("PASS screen lock hides the workspace and revokes the session");
    console.log(
      "PASS offline restart, MFA sign-in, company wizard, no external runtime in PATH",
    );
  });
} finally {
  rmSync(profile, { recursive: true, force: true });
}
