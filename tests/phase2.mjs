import assert from "node:assert/strict";
import { session, invoice, file } from "./client.mjs";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
const h = await session("hse"),
  c = await session("consultant");
const base = h.org();
const facility = (await h.call(base + "/facilities"))[0].id;
const key = randomUUID();
const docs = [
  invoice(100, key),
  invoice(100, key) + " ",
  invoice(0),
  invoice(100),
  invoice(100),
];
const ids = [];
for (let i = 0; i < docs.length; i++) {
  const { id } = await h.call(
    base + "/documents?facility=" + facility,
    file("review-" + i + ".xml", docs[i]),
    202,
  );
  ids.push(id);
}
const list = async () => h.call(base + "/proposals?facility=" + facility);
let items;
for (let n = 0; n < 60; n++) {
  const all = await list();
  items = ids.map((id) => all.find((p) => p.document_id === id));
  if (items.every(Boolean)) break;
  await wait(500);
}
assert.ok(items.every(Boolean), "worker timeout");
function verify(i, quantity, revision = 0, extra = {}, status = 201) {
  const p = items[i];
  return h.call(
    base + "/proposals/" + p.id + "/verify",
    {
      ...p.fields,
      quantity,
      revision,
      reason: "Test",
      start: "2026-01-01",
      end: "2026-02-01",
      ...extra,
    },
    status,
  );
}
assert.equal((await verify(0, "109.99")).approval, false);
assert.equal((await verify(0, "110", 1)).approval, false);
assert.equal((await verify(0, "110.01", 2)).approval, true);
await verify(0, "100", 1, {}, 412);
const duplicate = await verify(1, "100", 0, {}, 409);
await h.call(base + "/invoices/" + duplicate.invoice + "/documents/" + ids[1], {
  reason: "Confirmed duplicate",
});
assert.equal((await verify(2, "1")).approval, true);
assert.equal(
  (await verify(3, "100", 0, { edition: "TEST-v2" })).approval,
  true,
);
await verify(4, "100", 0, { unit: "m3" }, 422);
await verify(4, "100", 0, { start: "2026-12-15", end: "2027-01-15" });
const p = (await list()).find((p) => p.id === items[0].id);
const path = base + "/approvals/" + p.approval;
await h.call(path, { approved: true, reason: "Self" }, 403);
await c.call(path, { approved: true, reason: "No role" }, 403);
const second = await session("editor");
const correction = items[2];
await second.call(
  base + "/proposals/" + correction.id + "/verify",
  {
    ...correction.fields,
    quantity: "5",
    start: "2026-01-01",
    end: "2026-02-01",
    revision: 1,
    reason: "Recheck",
  },
  201,
);
const latest = (await list()).find((r) => r.id === correction.id);
await h.call(base + "/approvals/" + latest.approval, {
  approved: true,
  reason: "Verified evidence",
});
assert.equal((await list()).find((r) => r.id === correction.id).approved, true);
const batch = await second.call(
  base + "/documents?facility=" + facility,
  file(
    "two.xlsx",
    (await import("node:fs")).readFileSync("fixtures/generated/FREIGHT.xlsx"),
  ),
  [202, 409],
);
await second.call(
  base + "/documents?facility=" + facility,
  file(
    "rotate.pdf",
    (await import("node:fs")).readFileSync("fixtures/generated/EVN01004.pdf"),
  ),
  [202, 409],
);
for (let i = 0; i < 50; i++) {
  const all = await list();
  if (
    all.filter((r) => r.document_id === batch.id).length === 12 &&
    all.some((r) => r.fields.locator.rotation === 90)
  )
    break;
  await wait(300);
}
assert.equal(
  (await list()).filter((r) => r.document_id === batch.id).length,
  12,
);
const spreadsheet = (await list()).filter((r) => r.document_id === batch.id);
const first = spreadsheet.find((r) => r.fields.number === "LOG01");
const record = {
  ...first.fields,
  start: "2026-01-01",
  end: "2026-02-01",
  quality: "ESTIMATED",
};
const verifyPath = base + "/proposals/" + first.id + "/verify";
await second.call(verifyPath, record, 422);
await second.call(verifyPath, { ...record, quality: "BAD" }, 422);
assert.equal(
  (
    await second.call(
      verifyPath,
      { ...record, reason: "Estimate from log" },
      201,
    )
  ).approval,
  true,
);
const same = (await list()).filter((r) => r.document_id === batch.id);
assert.equal(same.filter((r) => !r.revision && !r.linked).length, 11);
assert.equal(
  (await h.call(base + "/proposals/" + first.id + "/history"))[0].quality,
  "ESTIMATED",
);
assert.deepEqual(
  await c.call(c.org(1) + "/proposals/" + first.id + "/history"),
  [],
);
assert.deepEqual(
  (await h.call(base + "/proposals/" + p.id + "/history")).map(
    (r) => r.revision,
  ),
  [3, 2, 1],
);
console.log(
  "PASS 2: async XML, duplicate, 9.99/10/10.01%, zero, override, stale, approval, cross-year",
);
