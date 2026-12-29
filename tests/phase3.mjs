import { session, file } from "./client.mjs";
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
const e = await session("editor"),
  h = await session("hse"),
  base = e.org();
const site = (await e.call(base + "/facilities")).find(
  (s) => s.code === "TEST01" && s.start === "2026-01-01",
);
const path = base + "/periods/" + site.period;
const input = {
  products: [
    {
      code: "STEEL-A",
      cn: "72010000",
      output: 50,
      ratio: 1,
      precursor_mass: 20,
      precursor_see: 1.5,
      route: "TEST",
    },
  ],
};
if (process.env.QA_PRODUCTS === "2") {
  input.products[0].ratio = 0.6;
  input.products.push({
    ...input.products[0],
    code: "STEEL-B",
    cn: "72020000",
    ratio: 0.4,
  });
}
if (!site.run) {
  const manifest = JSON.parse(readFileSync("fixtures/generated/expected.json"));
  for (const row of manifest) {
    const name = row.number + (row.number === "EVN01001" ? ".pdf" : ".xml");
    await e.call(
      base + "/documents?facility=" + site.id,
      file(name, readFileSync("fixtures/generated/" + name)),
      [202, 409],
    );
  }
  let items;
  for (let i = 0; i < 120; i++) {
    items = await e.call(base + "/proposals?facility=" + site.id);
    if (items.length >= 36) break;
    await wait(500);
  }
  assert.equal(items.length, 36);
  const preview = await e.call(path + "/preflight", input);
  for (const row of manifest) {
    const p = items.find((p) => p.fields.number === row.number);
    assert.ok(p, row.number);
    if (p.revision) continue;
    assert.equal(p.fields.quantity, row.quantity);
    await e.call(
      base + "/proposals/" + p.id + "/verify",
      { ...p.fields, ...row, reason: "Fixture" },
      201,
    );
  }
  const current = await h.call(path + "/preflight", input);
  const report = current.snapshot.report;
  assert.deepEqual(report.blockers, []);
  const diesel = manifest
    .filter((r) => r.unit === "L")
    .reduce((n, r) => n + Number(r.quantity), 0);
  const power = manifest
    .filter((r) => r.unit === "kWh")
    .reduce((n, r) => n + Number(r.quantity), 0);
  assert.ok(
    Math.abs(report.total - (diesel * 0.00268165716 + power * 0.00065)) < 1e-10,
  );
  assert.equal(report.entries.length, 60);
  const seal = (hash, status) =>
    h.call(
      path + "/lock",
      { ...input, reason: "Checked test fixtures" },
      status,
      { "If-Match": hash },
    );
  if (preview.input_hash !== current.input_hash)
    await seal(preview.input_hash, 412);
  const results = await Promise.all([
    seal(current.input_hash, [201, 423]),
    seal(current.input_hash, [201, 423]),
  ]);
  assert.equal(results.filter((r) => r.run).length, 1);
  const p = items[0],
    row = manifest.find((r) => r.number === p.fields.number);
  await e.call(
    base + "/proposals/" + p.id + "/verify",
    { ...p.fields, ...row, reason: "Locked", revision: 1 },
    423,
  );
}
const frozen = await e.call(path + "/preflight", {});
assert.equal(Number(frozen.display.total), frozen.snapshot.report.total);
assert.equal(Object.keys(frozen.display.activities).length, 36);
assert.equal(
  Number(frozen.display.scopes[2]),
  frozen.snapshot.report.totals["S2.GRID.CO2e"],
);
if (process.env.QA_PRODUCTS === "2") {
  const a = frozen.snapshot.report.allocations;
  assert.equal(a.length, 2);
  assert.ok(
    Math.abs(
      a[0].attributed + a[1].attributed - Number(frozen.display.scopes[1]),
    ) < 1e-11,
  );
}
assert.ok(frozen.locked_at && frozen.locked_by);
const replay = await h.call(base + "/runs/" + frozen.run + "/replay");
assert.ok(replay.match);
const row = frozen.snapshot.input.rows[0];
const usage = await e.call(base + "/documents/" + row.document_id + "/usage");
assert.equal(usage[0].run_id, frozen.run);
console.log(
  "PASS 3: complete annual inventory, totals, lock, replay, reverse trace",
  frozen.snapshot.report.total,
);
