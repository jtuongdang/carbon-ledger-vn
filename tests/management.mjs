import { session, file, invoice } from "./client.mjs";
import { env, enroll } from "./mfa.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { writeFileSync } from "node:fs";
const profile = {
  year: 2026,
  expected: ["GRID", "DO"],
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
await e.call(base + "/team", undefined, 403);
const team = base + "/team";
const login = "more-" + randomUUID(),
  password = randomUUID();
const second = await h.call(team, { login, password }, 201);
const staff = await session(login, password);
assert.equal(staff.clients.length, 1);
await h.call(team + "/" + second.id, { action: "DISABLE", reason: "QA" });
await staff.call("/me", undefined, 401);
await first.call("/login", { name: login, password }, 401);
await h.call(team + "/" + second.id, { action: "ENABLE", reason: "QA" });
const newPassword = randomUUID();
await h.call(team + "/" + second.id, {
  action: "RESET",
  reason: "QA",
  password: newPassword,
});
await first.call("/login", { name: login, password }, 401);
await session(login, newPassword);
assert.equal((await h.call(team)).length, 2);
const site = await h.call(
  base + "/sites",
  { code: "F02", facility: "QA II", profile },
  201,
);
const control = base + "/facilities/" + site.facility + "/equipment";
const machine = {
  code: "M1",
  kind: "METER",
  title: "Điện",
  responsible: "Kiểm thử",
};
await e.call(control, machine, 403);
const item = await h.call(control, machine, 201);
await h.call(control, machine, 409);
assert.equal((await e.call(control))[0].id, item.id);
await h.call(base + "/equipment/" + item.id, {
  action: "DISABLE",
  reason: "QA",
});
assert.equal((await h.call(control))[0].active, false);
assert.equal((await h.call(base + "/facilities")).length, 2);
console.log(
  "PASS phase 6: multi-site, editor suspension, reset, session revocation, asset register, unique codes and roles",
);
