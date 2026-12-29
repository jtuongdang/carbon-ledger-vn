// Đọc số, ngày và hệ số khi nhập tệp ERP. Không cần sổ hay máy chủ.
import assert from "node:assert/strict";
import {
  blank,
  cellNumber,
  importRows,
  rateApplies,
  rateBasis,
  remember,
} from "../esg-console/src/supplementData.ts";

const start = { ...blank("2026-01-01", "ESG", "ENERGY") };
const csv = (rows, head = "date;reference;name;quantity;unit") =>
  new File([[head, ...rows].join("\n")], "erp.csv");
const read = async (values, style, defaults = start) =>
  (
    await importRows(
      csv(values.map((v, i) => `2026-01-0${i + 1};HD-${i};Điện;${v};MWh`)),
      defaults,
      style,
    )
  ).map((row) => row.quantity);

// Chỉ có số dạng 1.234: không được đoán, vì sai là lệch 1.000 lần.
await assert.rejects(read(["1.234", "15"]), /Kiểu số trong tệp/);
await assert.rejects(read(["1,234"]), /Kiểu số trong tệp/);
assert.deepEqual(await read(["1.234", "15"], "comma"), ["1234", "15"]);
assert.deepEqual(await read(["1.234", "15"], "dot"), ["1.234", "15"]);
// Một số rõ nghĩa trong tệp quyết định cách đọc các số còn lại.
assert.deepEqual(await read(["1.234", "2.500,75"]), ["1234", "2500.75"]);
assert.deepEqual(await read(["1.234.567", "8.000"]), ["1234567", "8000"]);
assert.deepEqual(await read(["1.234", "4.76"]), ["1.234", "4.76"]);
assert.deepEqual(await read(["1,234", "4.76"]), ["1234", "4.76"]);
assert.deepEqual(await read(["0.052", "0", "120"]), ["0.052", "0", "120"]);
await assert.rejects(read(["1.234,5", "4.76"]), /lẫn dấu/);
await assert.rejects(read(["12", "-5"]), /“-5” không hợp lệ ở dòng 3/);
await assert.rejects(read(["1.234,5"], "dot"), /không hợp lệ ở dòng 2/);
console.log("PASS thousands and decimal separators are never guessed");

for (const [value, text] of [
  [0.1 + 0.2, "0.3"],
  [1234.5600000000001, "1234.56"],
  [1e-7, "0.0000001"],
  [0, "0"],
  [100, "100"],
  [1200000, "1200000"],
  [123456789.123, "123456789.123"],
  [1e-14, undefined],
  [-1, undefined],
  [1e15, undefined],
])
  assert.equal(cellNumber(value), text, String(value));
console.log("PASS Excel numbers without floating point tails or exponents");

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
const feed = {
  revision: 3,
  hash: "a".repeat(64),
  rates: [
    rate("2026-01-01", "2026-06-30", "0.5"),
    rate("2026-07-01", "2026-12-31", "0.7"),
  ],
};
const known = new Map();
remember(known, feed);
const chosen = {
  ...blank("2026-02-01", "S3", "1"),
  unit: "kg",
  factor: "0.5",
  basis: rateBasis(feed.rates[0], feed),
};
assert(rateApplies(chosen, known));
for (const change of [
  { date: "2026-07-01" },
  { unit: "t" },
  { code: "2" },
  { factor: "0.6" },
])
  assert(!rateApplies({ ...chosen, ...change }, known), JSON.stringify(change));
const load = (rows, head, defaults = chosen) =>
  importRows(csv(rows, head), defaults, "auto", known);
assert.equal((await load(["2026-06-30;A;Hàng;10;kg"]))[0].factor, "0.5");
await assert.rejects(
  load(["2026-06-30;A;Hàng;10;kg", "2026-07-01;B;Hàng;10;kg"]),
  /không áp dụng cho ngày hoặc đơn vị ở dòng 3/,
);
await assert.rejects(load(["2026-06-30;A;Hàng;10;t"]), /Đơn vị/);
const coded = "date;reference;name;quantity;unit;kind;code";
await assert.rejects(
  load(["2026-02-01;A;Hàng;10;kg;S3;5"], coded),
  /không thuộc nhóm của dòng 2/,
);
// Dòng không phải phát thải không mang theo hệ số đang chọn.
assert.equal(
  (await load(["2026-02-01;A;Điện;10;MWh;ESG;ENERGY"], coded))[0].factor,
  "",
);
// Tệp tự khai hệ số và căn cứ thì dùng đúng như tệp.
const own = await load(
  ["2026-08-01;A;Hàng;10;kg;2.5;Bảng riêng 2026"],
  "date;reference;name;quantity;unit;factor;basis",
);
assert.equal(own[0].factor + " " + own[0].basis, "2.5 Bảng riêng 2026");
console.log("PASS connected factors stay within their dates, unit and group");
