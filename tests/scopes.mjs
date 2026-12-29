import { session, file, invoice } from "./client.mjs";
import { env, enroll } from "./mfa.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { writeFileSync } from "node:fs";
const profile = {
  year: 2026,
  expected: ["GRID", "R32", "R134A", "R410A", "FREIGHT"],
  freightFactor: 0.12,
  freightBasis: "QA carrier 2026",
  gridYear: 2024,
  gridReason: "QA reference estimate",
  address: "QA address",
  boundary: "QA production",
  representative: "QA director",
  infrastructure: "QA site",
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
for (const kind of profile.expected) {
  const qty = kind === "GRID" ? 10000 : kind === "FREIGHT" ? 1000 : 1;
  const bytes = invoice(
    qty,
    kind + "01",
    "01",
    kind === "GRID" ? "kWh" : kind === "FREIGHT" ? "tkm" : "kg",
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
    category: kind,
    basis: "Verified records",
    start: "2026-01-01",
    end: "2027-01-01",
    edition: refs.edition,
    reason: "Independent review",
  };
  await e.call(post, { ...body, edition: "TEST-v1" }, 422);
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
assert.equal(Number(p.display.total), 10.2075);
const run = await h.call(
  path + "/lock",
  { reason: "Reviewed the grid proxy" },
  201,
  { "If-Match": p.input_hash },
);
const root = base + "/runs/" + run.run;
assert.equal((await h.call(root + "/replay")).match, true);

assert.equal(Number(p.display.scopes[3]), 0.12);
console.log(
  "PASS phase 8: Scope 1 HFC, Scope 2 grid, Scope 3 transport, MFA, approval, lock and replay",
);
const target = root + "/goals",
  plan = { year: 2030, reduction: 30, owner: "QA", measure: "Tiết kiệm điện" };
await e.call(target, plan, 403);
await h.call(target, { ...plan, reduction: 102 }, 422);
const goal = await h.call(target, plan, 201);
assert.equal(goal.limit, 7.14525);
const history = await h.call(base + "/facilities/" + facility + "/history");
assert.equal(history[0].plan.detail.limit, 7.14525);
assert.equal((await h.call(root + "/replay")).match, true);
console.log(
  "PASS phase 10: plan permissions, history, reduction and frozen checksum",
);
