import assert from "node:assert/strict";
import { session } from "./client.mjs";
const h = await session("hse"),
  e = await session("editor"),
  c = await session("consultant");
const site = (await e.call(e.org() + "/facilities"))[0];
const path = "/periods/" + site.period + "/supplement",
  url = e.org() + path;
const row = {
  kind: "DIRECT",
  code: "WATER",
  date: site.start,
  reference: "QA-123",
  name: "Nước thải",
  unit: "m3",
  quantity: "123.456789",
  factor: "1.2",
  basis: "QA only",
};
const req = { revision: 0, action: "SUBMIT", reason: "Kiểm kê", items: [row] };
assert.equal((await e.call(url)).current, null);
await c.call(c.org(1) + path, undefined, [403, 404]);
await h.call(url, req, 403);
const [first, second] = await Promise.all([
  e.call(url, req, [200, 409]),
  e.call(url, req, [200, 409]),
]);
assert([first, second].some((x) => x.code === "STALE_VERSION"));
let current = (await h.call(url)).current;
assert.equal(current.snapshot.report.direct, "0.1481481468");
assert.equal(current.state, "REVIEW");
const accept = { revision: 1, action: "ACCEPT", reason: "Đã kiểm tra" };
await e.call(url, accept, 403);
await e.call(url, { ...req, revision: 1 }, 409);
const result = await h.call(url, accept);
assert.equal(result.digest, current.digest);
assert.equal(result.state, "ACCEPTED");
await e.call(url, { ...req, revision: 2, items: [row, row] }, 422);
await e.call(url, { ...req, revision: 2, items: [{ ...row, quantity: "9" }] });
await h.call(url, { ...accept, revision: 3, action: "RETURN" });
assert.equal(
  (await e.call(url + "?revision=2")).current.digest,
  current.digest,
);
assert.equal((await e.call(url)).history.length, 4);
await h.call(h.org() + "/audit/verify");
console.log(
  "PASS scoped supplement, conflict, immutable history, role separation, decimal replay, audit",
);
const download = url + "/export/2/";
await e.call(download + "csv", undefined, 403);
const csv = await h.call(download + "csv");
assert(csv.toString().includes("0.1481481468"));
assert.equal((await h.call(download + "json")).digest, current.digest);
await h.call(download + "cbam", undefined, 422);
await h.call(url + "/invoice", { source: "SAP", number: "555" }, 422);
await h.call(url + "/sync", undefined, 422);
await h.call(url + "/factors", undefined, 422);
console.log("PASS saved CSV, snapshot JSON, CBAM year and connection guards");
