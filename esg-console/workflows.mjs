import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const phase = Number(process.argv[2] || 4);
const secrets = Object.fromEntries(
  readFileSync(".env", "utf8")
    .trim()
    .split("\n")
    .map((x) => x.split("=")),
);
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1100, height: 720 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(8000);
  const find = (s) => page.locator(s);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const org = page.getByLabel("Khách hàng"),
    period = page.getByLabel("Cơ sở và năm");
  const login = async (name) => {
    await find("[name=name]").fill(name);
    await find("[name=password]").fill(secrets[name.toUpperCase() + "_PASS"]);
    await button("Đăng nhập").click();
    if (name !== "auditor") await find(".home").waitFor();
  };
  const logout = async () => {
    await button("Đăng xuất").click();
    await find(".login").waitFor();
  };
  await page.goto(process.env.UI || "http://127.0.0.1:5176");
  await login("consultant");
  await org.selectOption({ index: 1 });
  await find(".home h1")
    .filter({ hasText: /Cần Thơ/ })
    .waitFor();
  await period.selectOption({ index: 1 });
  await find(".home")
    .getByText(/Cần Thơ.*2027/)
    .waitFor();
  await page.reload();
  await find(".home")
    .getByText(/Cần Thơ.*2027/)
    .waitFor();
  assert.equal(await button("Tạo kỳ").count(), 0);
  await logout();
  await login("hse");
  await find(".home")
    .getByText(/Đồng Nai.*2026/)
    .waitFor();
  assert.equal(await button("Tạo kỳ").count(), 1);
  console.log(
    "PASS desktop workspace: restored client/year, account isolation and role",
  );
  if (phase >= 2) {
    await button("Xác minh chứng từ").click();
    const search = page.getByLabel("Tìm chứng từ");
    await search.fill("two.xlsx");
    await find(".tools")
      .getByText(/12 dòng/)
      .waitFor();
    await page.getByRole("button", { name: "Trang sau" }).click();
    await find(".item").last().waitFor();
    await page.getByRole("button", { name: "Trang trước" }).click();
    await search.fill("LOG01");
    await button("Lịch sử").click();
    await find(".versions")
      .getByText(/Estimate from log/)
      .waitFor();
    assert.equal(await find("[name=quality]").inputValue(), "ESTIMATED");
    assert.equal(await button("Duyệt").count(), 1);
    await search.fill("review-0.xml");
    await find(".verify")
      .getByText(/Cần một người khác/)
      .waitFor();
    assert.equal(await button("Duyệt").count(), 0);
    await find(".paper mark").click();
    assert.equal(await find("#quantity").inputValue(), "110.01");
    console.log(
      "PASS queue: per-line status, search, history, quality and self-approval guard",
    );
  }
  if (phase >= 3) {
    await period.selectOption(
      await period
        .locator("option")
        .filter({ hasText: /Bình Dương.*2026/ })
        .getAttribute("value"),
    );
    await button("Sổ phát thải").click();
    const grid = find(".grid tbody tr");
    await grid.first().waitFor();
    await find(".page-count")
      .getByText(/36 dòng/)
      .waitFor();
    await page.getByLabel("Nguồn phát thải").selectOption("DO");
    await find(".page-count")
      .getByText(/12 dòng/)
      .waitFor();
    await page.getByLabel("Tháng hoạt động").selectOption("2026-01");
    assert.equal(await grid.count(), 1);
    await grid.first().press("Enter");
    const detail = page.getByRole("dialog", { name: /Chi tiết hoạt động/ });
    await detail.getByText("Số lượng gốc", { exact: true }).waitFor();
    await detail
      .getByRole("button", { name: "Phép tính", exact: true })
      .click();
    await detail.getByText("3 phép tính").waitFor();
    await detail
      .getByRole("button", { name: "Trang sau", exact: true })
      .click();
    await detail
      .locator(".calc")
      .getByText(/S1.DO.CO2/)
      .waitFor();
    await detail.getByRole("button", { name: "Đóng", exact: true }).click();
    await detail.waitFor({ state: "hidden" });
    await button("Xóa lọc").click();
    await find(".page-count")
      .getByText(/36 dòng/)
      .waitFor();
    console.log(
      "PASS ledger: source, month, 3 gas entries, original quantity, keyboard",
    );
  }
  if (phase >= 4) {
    const reports = button("Khóa kỳ & xuất báo cáo");
    await reports.click();
    await button("S1.DO.CH4").click();
    await find(".trace").waitFor();
    await find(".page-count")
      .getByText(/12 dòng/)
      .waitFor();
    assert.equal(
      await find(".grid tbody tr").first().locator("td").nth(11).innerText(),
      "CH4",
    );
    await find(".grid tbody tr").first().click();
    await find(".matched")
      .getByText(/S1.DO.CH4/)
      .waitFor();
    await page.keyboard.press("Escape");
    await reports.click();
    await button("Nhật ký khách hàng").click();
    await page.getByLabel("Loại thao tác").selectOption("LOCK");
    await find("dialog[open] tbody td")
      .getByText("Khóa kỳ", { exact: true })
      .first()
      .waitFor();
    await button("Kiểm tra toàn vẹn").click();
    await find("dialog[open]")
      .getByText(/Chuỗi hợp lệ/)
      .waitFor();
    await page.keyboard.press("Escape");
    await period.selectOption({ index: 0 });
    await button("Phân bổ sản phẩm (0)").click();
    await button("Thêm dòng").click();
    for (const n of [1, 2]) {
      for (const [key, v] of Object.entries({
        "Mã sản phẩm": "TEST-" + n,
        "CN 8 số": "72010000",
        "Tuyến công nghệ": "TEST",
        "Sản lượng (t)": "50",
        "Tỷ lệ (%)": "60",
      }))
        await page.getByLabel(key + " " + n, { exact: true }).fill(v);
    }
    await button("Áp dụng").click();
    await page
      .getByRole("alert")
      .getByText(/100%/)
      .or(find("dialog[open] .error").filter({ hasText: "100%" }))
      .first()
      .waitFor();
    await page.getByLabel("Tỷ lệ (%) 2").fill("40");
    await button("Áp dụng").click();
    await button("Phân bổ sản phẩm (2)").waitFor();
    await find(".line").filter({ hasText: "TEST-2" }).waitFor();
    await button("Bỏ phân bổ").click();
    await button("Phân bổ sản phẩm (0)").waitFor();
    console.log(
      "PASS report line to source, journal verification, two products, rejected 120%",
    );
    if (process.env.UI?.endsWith(":15176")) {
      const { session } = await import("../tests/client.mjs");
      const h = await session("hse");
      const site = (await h.call(h.org() + "/facilities")).find((s) => s.run);
      const { grant } = await h.call(
        h.org() + "/runs/" + site.run + "/grants",
        {
          subject: (await session("auditor")).user,
          hours: 1,
          allowOriginal: false,
        },
        201,
      );
      const link = process.env.UI + "/?review=" + h.clients[0].id + "/" + grant;
      await logout();
      await login("auditor");
      const inspect = async () => {
        await page.getByLabel("Liên kết thẩm định").fill(link);
        await button("Mở hồ sơ").click();
      };
      try {
        await inspect();
        await find(".review tbody tr").nth(59).waitFor();
        assert.equal(await find(".review a").count(), 0);
      } finally {
        await h.call(h.org() + "/grants/" + grant + "/revoke", {});
      }
      await page.reload();
      await inspect();
      await page.getByText(/quyền truy cập đã được thu hồi/).waitFor();
      console.log(
        "PASS desktop auditor: paste link, redacted access, revoked link",
      );
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
