import { session, file, invoice } from "./client.mjs";
import { env, enroll } from "./mfa.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { readFileSync, writeFileSync } from "node:fs";
const profile = {
  year: 2026,
  expected: ["GRID", "DO"],
  gridYear: 2024,
  gridReason: "QA reference estimate",
  address: "QA address",
  boundary: "QA production",
  representative: "QA director",
  infrastructure: "QA site",
  registration: "GP QA 123",
  industry: "QA manufacturing",
  dataSystem: "QA digital meters",
  sinks: "QA woodland",
};
const test = {
  companyName: "QA Company",
  facility: "QA Plant",
  operator: "qa-" + randomUUID(),
  password: randomUUID(),
  tax: "9999999999",
  profile,
};
const first = await session("hse");
await first.call("/companies", test, 403);
const newPass = randomUUID();
const { a: h, secret } = await enroll("hse", env.HSE_PASS, newPass);
const refs = await h.call("/references");
assert.equal(refs.items.length, 32);
await h.call(
  "/companies",
  { ...test, profile: { ...profile, gridReason: "" } },
  422,
);
const { org, facility, period } = await h.call("/companies", test, 201);
const base = "/v1/orgs/" + org,
  path = base + "/periods/" + period;
const weak = await session(test.operator, test.password);
await weak.call(base + "/facilities", undefined, 403);
const { a: e } = await enroll(test.operator, test.password, randomUUID());
assert.equal(e.clients.length, 1);
await e.call(h.org() + "/facilities", undefined, 404);
await (await session("consultant")).call(base + "/facilities", undefined, 404);
await h.call(
  base + "/facilities/" + facility + "/periods",
  { year: 2027 },
  422,
);
await h.call(
  base + "/facilities/" + facility + "/business-periods",
  { ...profile, year: 2027 },
  201,
);
for (const kind of ["GRID", "DO"]) {
  const qty = kind === "GRID" ? 10000 : 1000;
  const bytes = invoice(
    qty,
    kind + "01",
    "01",
    kind === "GRID" ? "kWh" : "L",
    kind,
  );
  const { id } = await e.call(
    base + "/documents?facility=" + facility,
    file(kind + ".xml", bytes),
    202,
  );
  let proposal;
  for (let i = 0; i < 60 && !proposal; i++) {
    await wait(300);
    proposal = (await e.call(base + "/proposals?facility=" + facility)).find(
      (x) => x.document_id === id,
    );
  }
  assert.ok(proposal);
  const post = base + "/proposals/" + proposal.id + "/verify";
  const body = {
    ...proposal.fields,
    start: "2026-01-01",
    end: "2027-01-01",
    edition: refs.edition,
    reason: "Independent review",
  };
  await e.call(post, { ...body, edition: "TEST-v1" }, 422);
  // R22 chưa có hệ số được công bố trong danh mục: không được xác nhận.
  await e.call(post, { ...body, category: "R22", unit: "kg" }, 422);
  await h.call(post, body, 403);
  if (kind === "DO") {
    await e.call(post, body, 422);
    Object.assign(body, {
      density: 0.84,
      ncv: 43,
      basis: "QA fuel certificate",
    });
  }
  assert.ok((await e.call(post, body, 201)).approval);
  const preview = await h.call(path + "/preflight", {});
  assert.ok(
    preview.snapshot.report.blockers.some((b) =>
      b.startsWith("APPROVAL_REQUIRED"),
    ),
  );
  const row = (await h.call(base + "/proposals?facility=" + facility)).find(
    (x) => x.id === proposal.id,
  );
  await h.call(base + "/approvals/" + row.approval, {
    approved: true,
    reason: "Approved QA annual evidence",
  });
}
const p = await h.call(path + "/preflight", {});
assert.deepEqual(p.snapshot.report.blockers, []);
assert.ok(p.snapshot.report.warnings.includes("GRID_PROXY"));
assert.equal(Number(p.display.total), 6.187 + 2.68526916);
const run = await h.call(
  path + "/lock",
  { reason: "Reviewed the grid proxy" },
  201,
  { "If-Match": p.input_hash },
);
const root = base + "/runs/" + run.run;
const [header, ...rows] = readFileSync(
  "docs/desktop/mau-noi-bo-2026.tsv",
  "utf8",
)
  .trim()
  .split(/\r?\n/)
  .map((row) => row.split("\t"));
const items = rows.map((row) =>
  Object.fromEntries(header.map((name, i) => [name, row[i]])),
);
const calc = await e.call(path + "/supplement", {
  revision: 0,
  action: "PREVIEW",
  items,
  reason: "QA",
});
assert.equal(calc.core.total, "8.872269160000");
assert.equal(calc.report.rows.length, 52);
assert.equal(calc.report.direct, "0.6");
assert.equal(calc.report.valueChain, "0.15");
assert.equal(calc.report.combined, "9.62226916");
assert.equal(calc.report.balances["CREDIT/CREDIT-01"], "22");
assert.equal(calc.report.balances["QUOTA/QUOTA-01"], "22");
assert.equal(calc.report.products[0].intensity, "0.1");
assert.equal(calc.report.metrics.WOMEN_PCT, "45");
assert.equal(calc.report.goods[0].directPerTonne, "0.8");
assert.deepEqual(calc.report.warnings, []);
console.log(
  "PASS 52 simulated rows, ledger preserved, all supplemental modules, totals and exclusions",
);
assert.equal((await h.call(root + "/replay")).match, true);
await e.call(root + "/exports", { kind: "VN06_DOCX" }, 403);
const job = await h.call(root + "/exports", { kind: "EVIDENCE_ZIP" }, 202);
for (let i = 0; i < 80; i++) {
  await wait(500);
  if ((await h.call(root + "/exports"))[0]?.status === "DONE") break;
}
const bytes = await h.call(base + "/exports/" + job.id);
writeFileSync(process.env.OUT + "/business.zip", bytes);
console.log(
  "PASS business MFA, new company, editor separation, proxy, conversions, approvals, lock, replay and ZIP",
);
const { commercialUI } = await import("../esg-console/business.e2e.mjs");
await commercialUI(newPass, secret);
