// Run after phase3.mjs on a disposable ledger.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { session, file, invoice } from "./client.mjs";

const manager = await session("hse");
const editor = await session("editor");
const base = manager.org();
const site = (await manager.call(base + "/facilities")).find(
  (s) => s.code === "TEST01" && s.start === "2026-01-01",
);
const root = base + "/runs/" + site.run + "/forms/";
await editor.call(root + "YEAR", undefined, 403);
await manager.call(root + "PAIR", { revision: 0, fields: {} }, 409);
await manager.call(
  root + "PLAN",
  { revision: 0, fields: { base2029: "2", cut2029: "3" } },
  422,
);
await manager.call(
  root + "RESULT",
  { revision: 0, fields: { achieved: "2e3" } },
  422,
);
const prior = await manager.call(
  base + "/facilities/" + site.id + "/periods",
  { year: 2025 },
  201,
);
const period = base + "/periods/" + prior.period;
for (let month = 1; month <= 12; month++) {
  const mm = String(month).padStart(2, "0");
  for (const [unit, category] of [
    ["L", "DO"],
    ["kWh", "GRID"],
  ]) {
    const number = "QA25" + category + mm;
    const xml = invoice(100, number, mm, unit, category).replace(
      "2026-",
      "2025-",
    );
    await editor.call(
      base + "/documents?facility=" + site.id,
      file(number + ".xml", xml),
      202,
    );
  }
}
let items;
for (let i = 0; i < 100; i++) {
  items = (await editor.call(base + "/proposals?facility=" + site.id)).filter(
    (p) => p.fields.number.startsWith("QA25"),
  );
  if (items.length === 24) break;
  await wait(500);
}
assert.equal(items.length, 24);
for (const p of items) {
  const month = Number(p.fields.number.slice(-2));
  const day = (m) =>
    new Date(Date.UTC(2025, m - 1, 1)).toISOString().slice(0, 10);
  await editor.call(
    base + "/proposals/" + p.id + "/verify",
    {
      ...p.fields,
      start: day(month),
      end: day(month + 1),
      reason: "QA 2025",
    },
    201,
  );
}
const preview = await manager.call(period + "/preflight", { products: [] });
assert.deepEqual(preview.snapshot.report.blockers, []);
await manager.call(period + "/lock", { products: [], reason: "QA 2025" }, 201, {
  "If-Match": preview.input_hash,
});
for (const code of ["YEAR", "PAIR", "RESULT", "PLAN"]) {
  const url = root + code;
  const draft = await manager.call(url);
  assert.equal(draft.context.year, 2026);
  if (code === "PAIR") {
    assert.equal(draft.fields.method, "QA method");
    assert.equal(draft.fields.prior_method, "");
  }
  assert.equal(draft.context.prior.total, preview.display.total);
  const fields = Object.fromEntries(
    draft.schema.map((f) => [f.key, f.numeric ? "12,50" : "QA " + f.key]),
  );
  const body = { revision: 0, fields };
  const saved = await manager.call(url, body);
  assert.equal(saved.revision, 1);
  assert.deepEqual(saved.missing, []);
  await manager.call(url, body, 409);
  let current;
  for (let i = 0; i < 100; i++) {
    current = await manager.call(url);
    if (current.files.every((f) => f.status === "DONE" || f.status === "DEAD"))
      break;
    await wait(400);
  }
  assert.equal(current.files.length, 2);
  for (const job of current.files) {
    assert.equal(job.status, "DONE");
    const path = base + "/exports/" + job.id;
    await editor.call(path, undefined, 403);
    const data = await manager.call(path);
    assert.equal(data.toString("ascii", 0, 2), "PK");
  }
  if (code === "RESULT") {
    const register = file(
      "test.pdf",
      readFileSync("fixtures/generated/EVN01001.pdf"),
    );
    for (const [key, value] of Object.entries({
      revision: "1",
      number: "QA-01",
      signer: "QA",
      place: "QA",
      date: "2025-01-01",
      recipients: "QA",
      confirmed: "yes",
    }))
      register.set(key, value);
    await editor.call(url + "/issue", register, 403);
    const issued = await manager.call(url + "/issue", register);
    assert.ok(issued.file);
    await manager.call(url + "/issue", register, 409);
    await manager.call(url, { revision: 1, fields }, 409);
    await manager.call(url + "/withdraw", { revision: 1, reason: "Test" });
    await manager.call(url + "/withdraw", { revision: 1, reason: "Test" }, 409);
    await manager.call(url, { revision: 1, fields });
  }
  console.log("PASS", code, "render, access and revisions");
}
await manager.call(base + "/audit/verify");
console.log("PASS year pair, external signing register, withdrawal and audit");
