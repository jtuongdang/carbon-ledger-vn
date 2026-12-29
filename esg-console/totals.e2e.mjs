// Đối chiếu tổng: bản khóa, Tổng quan, Xu hướng, Word và Excel phải cùng một số.
// Chạy: node tests/native.cjs esg-console/totals.e2e.mjs (sổ QA dùng một lần).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { chromium } from "playwright";
import { session, file, invoice } from "../tests/client.mjs";
import { env, enroll, otp } from "../tests/mfa.mjs";

const profile = {
  year: 2026,
  expected: ["GRID", "DO"],
  gridYear: 2024,
  gridReason: "QA reference estimate",
  address: "QA address",
  boundary: "QA totals",
  representative: "QA director",
  infrastructure: "QA site",
};
const company = {
  companyName: "QA Totals",
  facility: "QA Totals Plant",
  operator: "qa-" + randomUUID(),
  password: randomUUID(),
  tax: "8888888888",
  profile,
};
const password = randomUUID();
const { a: h, secret } = await enroll("hse", env.HSE_PASS, password);
const { org, facility, period } = await h.call("/companies", company, 201);
const base = "/v1/orgs/" + org,
  path = base + "/periods/" + period;
// Kỳ 2027 để hóa đơn qua năm được chia phần.
await h.call(
  base + "/facilities/" + facility + "/business-periods",
  { ...profile, year: 2027 },
  201,
);
const { a: e } = await enroll(company.operator, company.password, randomUUID());
const { edition } = await h.call("/references");

async function post(name, bytes, category, spans) {
  const { id } = await e.call(
    base + "/documents?facility=" + facility,
    file(name, bytes),
    202,
  );
  let rows = [];
  for (let i = 0; i < 100 && rows.length < spans.length; i++) {
    await wait(200);
    rows = (await e.call(base + "/proposals?facility=" + facility)).filter(
      (x) => x.document_id === id,
    );
  }
  assert.equal(rows.length, spans.length, name);
  rows.sort((a, b) => Number(a.line_key) - Number(b.line_key));
  for (const [i, row] of rows.entries()) {
    const [start, end] = spans[i];
    await e.call(
      base + "/proposals/" + row.id + "/verify",
      {
        ...row.fields,
        category,
        start,
        end,
        edition,
        reason: "QA totals",
        ...(category === "DO"
          ? { density: 0.84, ncv: 43, basis: "QA fuel certificate" }
          : {}),
      },
      201,
    );
  }
}
const year = ["2026-01-01", "2027-01-01"];
// Tổng lớn, số rất nhỏ, hóa đơn qua năm và 30 dòng dầu lẻ.
await post(
  "large.xml",
  invoice("100000000000.123456789", "LARGE", "01"),
  "GRID",
  [year],
);
await post("tiny.xml", invoice("0.000001", "TINY", "02"), "GRID", [
  ["2026-02-01", "2026-03-01"],
]);
await post("cross.xml", invoice("1000.123456789", "CROSS", "12"), "GRID", [
  ["2026-12-15", "2027-01-15"],
]);
const quantities = Array.from(
  { length: 30 },
  (_, i) => (i + 1) * 37 + "." + String((i + 1) * 123456789).slice(0, 9),
);
const many =
  "<HDon><DLHDon><TTChung><KHHDon>C26TEST</KHHDon><SHDon>MANY</SHDon><NLap>2026-03-01</NLap></TTChung><NDHDon><NBan><MST>TEST001</MST></NBan><DSHHDVu>" +
  quantities
    .map(
      (q) =>
        "<HHDVu><THHDVu>DO</THHDVu><SLuong>" +
        q +
        "</SLuong><DVTinh>L</DVTinh></HHDVu>",
    )
    .join("") +
  "</DSHHDVu></NDHDon></DLHDon></HDon>";
await post(
  "many.xml",
  many,
  "DO",
  quantities.map((_, i) => {
    if (!i) return year;
    const month = String((i % 11) + 1).padStart(2, "0");
    return [
      "2026-" + month + "-03",
      "2026-" + String((i % 11) + 2).padStart(2, "0") + "-17",
    ];
  }),
);
for (const row of await h.call(base + "/proposals?facility=" + facility))
  if (row.approval && row.approved === null)
    await h.call(base + "/approvals/" + row.approval, {
      approved: true,
      reason: "QA totals approved",
    });
const preview = await h.call(path + "/preflight", {});
assert.deepEqual(preview.snapshot.report.blockers, []);
const { run } = await h.call(
  path + "/lock",
  { reason: "QA totals lock" },
  201,
  { "If-Match": preview.input_hash },
);
const { display } = await h.call(path + "/preflight", {});
const { info } = await h.call(path + "/overview");

// Số thập phân thành số nguyên 10^-12 để cộng và làm tròn không qua số thực.
const units = (text) => {
  const [whole, fraction = ""] = text.split(".");
  assert(/^\d+$/.test(whole) && /^\d{0,12}$/.test(fraction), text);
  return BigInt(whole + fraction.padEnd(12, "0"));
};
function vi(text, places) {
  const step = 10n ** BigInt(12 - places);
  const n = String((units(text) + step / 2n) / step).padStart(places + 1, "0");
  const fraction = n.slice(-places).replace(/0+$/, "");
  return (
    n.slice(0, -places).replace(/\B(?=(\d{3})+(?!\d))/g, ".") +
    (fraction ? "," + fraction : "")
  );
}
assert.equal(typeof info.total, "string", "overview must send decimal text");
assert.equal(info.total, display.total);
assert.deepEqual(info.totals, display.lines);
assert.equal(
  Object.values(display.lines).reduce((n, v) => n + units(v), 0n),
  units(display.total),
);
const floating = Object.values(display.lines).reduce(
  (n, v) => n + Number(v),
  0,
);
console.log(
  "Tổng khóa",
  display.total,
  "| cộng bằng số thực sẽ hiện",
  floating.toLocaleString("vi-VN", { maximumFractionDigits: 9 }),
);

for (const kind of ["VN06_DOCX", "VN06_XLSX"]) {
  const job = await h.call(base + "/runs/" + run + "/exports", { kind }, 202);
  let done;
  for (let i = 0; i < 100 && done !== "DONE"; i++) {
    await wait(300);
    done = (await h.call(base + "/runs/" + run + "/exports")).find(
      (x) => x.id === job.id,
    )?.status;
  }
  assert.equal(done, "DONE", kind);
  writeFileSync(
    process.env.OUT + "/totals." + kind.slice(5).toLowerCase(),
    await h.call(base + "/exports/" + job.id),
  );
}
writeFileSync(process.env.OUT + "/totals.json", JSON.stringify(display));
execFileSync("python3", ["tests/totals.py"], { stdio: "inherit" });

const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1230, height: 800 },
  });
  page.setDefaultTimeout(15000);
  await page.goto(process.env.UI);
  await page.fill("[name=name]", "hse");
  await page.fill("[name=password]", password);
  await page.click(".login [type=submit]");
  await page.fill("#otp", otp(secret));
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.locator(".home").waitFor();
  // Choosing the company that is already shown fires no change in a real browser.
  const company = page.getByLabel("Khách hàng");
  await company.waitFor();
  if ((await company.inputValue()) !== org) await company.selectOption(org);
  await page.getByLabel("Cơ sở và năm").selectOption(period);
  await page.locator(".sum-title strong").waitFor();
  await page.screenshot({ path: ".native/totals.png", fullPage: true });
  const shown = await page
    .locator(".sum-title strong span")
    .nth(1)
    .textContent();
  assert.equal(shown.trim(), vi(display.total, 9) + " tCO₂e", "overview total");
  for (const [key, value] of Object.entries(display.lines))
    assert.equal(
      await page
        .locator(".ov-chart", { has: page.locator(`[title="${key}"]`) })
        .locator("b")
        .textContent(),
      vi(value, 9),
      key,
    );
  await page.getByRole("button", { name: "Xu hướng" }).click();
  const cell = page.locator("dialog[open] tbody tr td.num").first();
  await cell.waitFor();
  assert.equal((await cell.innerText()).trim(), vi(display.total, 6), "trend");
  console.log(
    "PASS totals: overview and trend screens show the sealed decimal figures",
  );
} finally {
  await browser.close();
}
