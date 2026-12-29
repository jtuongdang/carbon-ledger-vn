import { chromium } from "playwright";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { otp } from "../tests/mfa.mjs";
import { invoice } from "../tests/client.mjs";
export async function commercialUI(password, secret) {
  assert.equal(process.env.UI, "http://127.0.0.1:15176");
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const errors = [];
    const open = async (name, pwd) => {
      const p = await browser.newPage({
        viewport: { width: 1230, height: 800 },
      });
      p.on("pageerror", (e) => errors.push(e.message));
      p.setDefaultTimeout(9000);
      const res = await p.goto(process.env.UI);
      assert.ok(
        res
          .headers()
          ["content-security-policy"].includes("frame-ancestors 'none'"),
      );
      await p.fill("[name=name]", name);
      await p.fill("[name=password]", pwd);
      await p.click(".login [type=submit]");
      return p;
    };
    async function layout(page, screen) {
      for (const [width, height] of [
        [1440, 900],
        [980, 620],
        [1230, 800],
      ]) {
        await page.setViewportSize({ width, height });
        const clipped = await page.evaluate(async () => {
          await document.fonts.ready;
          return [
            ...document.querySelectorAll(
              document.querySelector("dialog[open]")
                ? "dialog[open] button"
                : "header>button,.ribbon button,main button",
            ),
          ]
            .filter(
              (el) =>
                el.offsetWidth &&
                (el.scrollHeight > el.clientHeight + 1 ||
                  el.scrollWidth > el.clientWidth + 1),
            )
            .map((el) => el.textContent);
        });
        if (width === 980)
          await page.screenshot({ path: ".native/ui-" + screen + ".png" });
        assert.deepEqual(clipped, [], screen + " " + width);
      }
    }
    const h = await open("hse", password);
    const button = (p, name) => p.getByRole("button", { name, exact: true });
    await h.fill("#otp", otp(secret));
    await button(h, "Đăng nhập").click();
    await h.locator(".home").waitFor();
    await button(h, "Hệ số").click();
    await h.locator("dialog[open] tbody tr").nth(10).waitFor();
    await h.keyboard.press("Escape");
    // Enter submits the password change. It must never offer to replace recovery codes.
    await button(h, "Bảo mật").click();
    const security = h.locator("dialog[open]");
    const asked = [];
    const answer = (d) => (asked.push(d.message()), d.dismiss());
    h.on("dialog", answer);
    await security.locator("[name=password]").fill(password);
    await security.locator("[name=newPassword]").fill("QA password one 1");
    await security.locator("[name=repeat]").fill("QA password two 2");
    await security.locator("[name=repeat]").press("Enter");
    await security.getByText("Mật khẩu nhập lại chưa khớp.").waitFor();
    assert.deepEqual(asked, []);
    await security.locator("#issueCodes").click();
    assert.equal(asked.length, 1);
    h.off("dialog", answer);
    await h.keyboard.press("Escape");
    console.log("PASS Enter changes the password, codes need their own button");
    await button(h, "Doanh nghiệp mới").click();
    await layout(h, "company");
    const fields = {
      companyName: "QA Fabric",
      facility: "QA HCM",
      tax: "1111111111",
      operator: "qa-operator",
      password: randomUUID(),
      address: "QA HCM",
      boundary: "Factory A",
      representative: "QA HSE",
      infrastructure: "Warehouse A",
      registration: "GP QA UI",
      industry: "Chế tạo máy",
      dataSystem: "Đồng hồ điện tử",
      sinks: "Không có",
      year: "2026",
    };
    const modal = h.locator("dialog[open]");
    for (const [field, v] of Object.entries(fields))
      await modal.locator("[name=" + field + "]").fill(v);
    await modal.locator("[name=gridYear]").selectOption("2024");
    await modal.locator("[name=gridReason]").fill("Internal assessment");
    await button(h, "Lưu hồ sơ").click();
    await h.locator(".home h1").filter({ hasText: "QA HCM" }).waitFor();
    await layout(h, "business");
    await h.locator("#management").click();
    await h.locator(".management tbody tr").first().waitFor();
    await layout(h, "team");
    await button(h, "Thiết bị và khu vực").click();
    await h.locator(".management > form [name=code]").fill("TS01");
    await h
      .locator(".management > form [name=title]")
      .fill("Máy phát dự phòng");
    await h.locator(".management > form [name=responsible]").fill("Trưởng ca");
    await button(h, "Lưu thay đổi").click();
    await h
      .locator(".management tbody")
      .getByText("Máy phát dự phòng")
      .waitFor();
    await layout(h, "equipment");
    await h.keyboard.press("Escape");
    const p = await open(fields.operator, fields.password);
    await p.getByText(/Hồ sơ doanh nghiệp yêu cầu/).waitFor();
    await button(p, "Bảo mật").click();
    const setup = p.locator("dialog[open]");
    await setup.locator("[name=password]").fill(fields.password);
    await button(p, "Tạo khóa ghép").click();
    const key = await setup.locator(".secret").textContent();
    const own = randomUUID();
    await setup.locator("[name=newPassword]").fill(own);
    await setup.locator("[name=repeat]").fill(own);
    await setup.locator("[name=code]").fill(otp(key));
    await button(p, "Xác nhận và bật").click();
    await p.locator(".home h1").filter({ hasText: "QA HCM" }).waitFor();
    await button(p, "Xác minh chứng từ").click();
    await p.locator("[type=file]").setInputFiles({
      name: "QA.xml",
      mimeType: "application/xml",
      buffer: Buffer.from(invoice(130, "QA123")),
    });
    await p.locator(".verify textarea").fill("Invoice checked");
    await button(p, "Xác nhận").click();
    await p.locator(".item").getByText("Chờ duyệt").waitFor();
    await button(h, "Xác minh chứng từ").click();
    await h.locator(".verify textarea").fill("Annual test");
    assert.ok(await h.locator("#quantity").isDisabled());
    await layout(h, "queue");
    await button(h, "Duyệt").click();
    await h.locator(".item").getByText("Đã ghi sổ").waitFor();
    await button(h, "Khóa kỳ & xuất báo cáo").click();
    await h.getByText(/11 lỗi chặn/).waitFor();
    assert.ok(await button(h, "Khóa kỳ").isDisabled());
    await layout(h, "reports");
    // Bản in phải đủ mọi dòng lỗi chặn, không cắt theo vùng cuộn.
    await h.emulateMedia({ media: "print" });
    assert.deepEqual(
      await h
        .locator(".card section")
        .evaluateAll(
          (all) =>
            all.filter((el) => el.scrollHeight > el.clientHeight + 1).length,
        ),
      0,
    );
    await h.emulateMedia({ media: "screen" });
    assert.deepEqual(errors, []);
    console.log(
      "PASS business desktop: MFA challenge and setup, catalog, new business, XML, read-only approval, missing-month block",
    );
  } finally {
    await browser.close();
  }
}
