// Nhập tệp, hệ số kết nối và giữ bản nháp trong Kiểm kê mở rộng.
// Chạy: node tests/native.cjs esg-console/supplement-import.e2e.mjs
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { env } from "../tests/mfa.mjs";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const errors = [];
  async function open(name) {
    const context = await browser.newContext({
      viewport: { width: 1230, height: 800 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8500);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(process.env.UI);
    await page.fill("[name=name]", name);
    await page.fill("[name=password]", env[name.toUpperCase() + "_PASS"]);
    await page.locator(".login .primary").click();
    await page.locator(".home").waitFor();
    return page;
  }
  const enter = async (page) => {
    await page
      .getByRole("button", { name: "Kiểm kê mở rộng", exact: true })
      .first()
      .click();
    return page.locator(".supplement");
  };
  const page = await open("editor");
  // Nguồn hệ số giả: tắt được giữa chừng, các kết nối khác vẫn bật.
  let factorsUp = true;
  const rate = (from, until, factor) => ({
    kind: "S3",
    code: "1",
    unit: "kg",
    gas: "CO2e",
    factor,
    gwp: "1",
    from,
    until,
    source: "QA giả định",
  });
  await page.route("**/supplement/connections", (route) =>
    route.fulfill({
      json: { sap: false, invoices: true, factors: true, share: true },
    }),
  );
  await page.route("**/supplement/factors", (route) =>
    factorsUp
      ? route.fulfill({
          json: {
            revision: 1,
            hash: "b".repeat(64),
            rates: [
              rate("2026-01-01", "2026-06-30", "0.5"),
              rate("2026-07-01", "2026-12-31", "0.7"),
            ],
          },
        })
      : route.fulfill({ status: 502, json: { code: "PROVIDER_ERROR" } }),
  );
  const root = await enter(page);
  const press = (name) =>
    root.getByRole("button", { name, exact: true }).click();
  const input = (name) => root.locator("[name=" + name + "]");
  const send = (name, buffer) =>
    root
      .locator("input[type=file]")
      .setInputFiles({ name, mimeType: "application/octet-stream", buffer });
  const header = "Ngày hạch toán;Số chứng từ;Diễn giải;Số lượng;ĐVT\n";

  await input("kind").selectOption("ESG");
  await input("code").selectOption("ENERGY");
  await press("Kết nối");
  await press("Nhập tệp");
  // Ô chọn kiểu số không được làm phần nhập tệp phải cuộn.
  for (const [width, height] of [
    [980, 660],
    [1440, 900],
    [1230, 800],
  ]) {
    await page.setViewportSize({ width, height });
    if (width === 980) await page.screenshot({ path: ".native/ui-import.png" });
    assert(
      await root
        .locator(".ext-body")
        .evaluate((e) => e.scrollHeight <= e.clientHeight + 1),
      "import pane scrolls at " + width,
    );
  }
  const grouped = Buffer.from(header + "2026-01-05;HD-1;Điện;1.234;MWh");
  await send("misa.csv", grouped);
  await root.getByText(/Chọn Kiểu số trong tệp/).waitFor();
  await input("numbers").selectOption("comma");
  await send("misa.csv", grouped);
  await root.getByText("1234 MWh").waitFor();
  console.log("PASS ambiguous thousands stop the import until a style is set");

  // Ô công thức của Excel lưu 0.30000000000000004 dù chỉ hiện 0,3.
  const workbook = execFileSync("python3", [
    "-c",
    "import sys,io,openpyxl\n" +
      "b=openpyxl.Workbook();s=b.active\n" +
      "s.append(['date','reference','name','quantity','unit'])\n" +
      "s.append(['2026-01-06','XL-1','Tong',0.1+0.2,'MWh'])\n" +
      "s.append(['2026-01-07','XL-2','Nho',1e-7,'MWh'])\n" +
      "f=io.BytesIO();b.save(f);sys.stdout.buffer.write(f.getvalue())",
  ]);
  await press("Kết nối");
  await send("sap.xlsx", workbook);
  await root.getByText("0.3 MWh").waitFor();
  await root.getByText("0.0000001 MWh").waitFor();
  console.log("PASS calculated Excel quantities import without float tails");

  await press("Thêm mới");
  await input("kind").selectOption("S3");
  await input("reference").fill("S3-01");
  await input("name").fill("Vật tư");
  await input("quantity").fill("10");
  await input("date").fill("2026-02-01");
  const picker = root
    .locator("label")
    .filter({ hasText: "Hệ số kết nối" })
    .locator("select");
  await picker.selectOption("0");
  await input("date").fill("2026-08-01");
  await press("Thêm dòng");
  await root.getByText(/không khớp ngày, đơn vị/).waitFor();
  await picker.selectOption("0");
  assert.equal(await input("factor").inputValue(), "0.7");
  await press("Thêm dòng");
  await root.getByText("S3-01").waitFor();
  console.log("PASS a connected factor cannot be kept outside its dates");

  factorsUp = false;
  await page
    .getByRole("button", { name: "Trang chủ", exact: true })
    .first()
    .click();
  await enter(page);
  await press("Kết nối");
  await press("Cấu hình và hệ số");
  await root.getByText("Không lấy được dữ liệu nhà cung cấp.").waitFor();
  await root.getByText("Đã cấu hình kết nối").waitFor();
  await press("Thư mục LAN");
  assert(
    await root
      .getByRole("button", { name: "Đọc bản mạng", exact: true })
      .isEnabled(),
  );
  console.log("PASS a factor source outage leaves the other connections on");

  // Tạo kỳ mới khi còn bản nháp: phải hỏi, chọn Hủy thì không mất gì.
  const h = await open("hse");
  const draft = await enter(h);
  await draft.locator("[name=reference]").fill("NHAP-01");
  const asked = [];
  let accept = false;
  h.on("dialog", (d) => {
    asked.push(d.message());
    return accept ? d.accept() : d.dismiss();
  });
  let created = 0;
  h.on("request", (r) => {
    if (r.method() === "POST" && /\/periods$/.test(r.url())) created++;
  });
  await h.getByRole("button", { name: "Tạo kỳ", exact: true }).click();
  const form = h.locator("dialog[open]");
  await form.locator("[name=year]").fill("2031");
  await form.locator(".primary").click();
  await h.waitForFunction(() => true);
  assert.equal(asked.length, 1);
  assert.match(asked[0], /chưa lưu/);
  assert.equal(created, 0);
  assert.equal(await draft.locator("[name=reference]").inputValue(), "NHAP-01");
  accept = true;
  await form.locator(".primary").click();
  await h.getByText("Đã tạo kỳ 2031").waitFor();
  assert.equal(created, 1);
  console.log("PASS creating a period asks before dropping an unsaved draft");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
