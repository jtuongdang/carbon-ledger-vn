import { randomUUID, randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import fs from "node:fs";
import { join, basename } from "node:path";
import { enroll, env } from "./mfa.mjs";
const profile = process.env.QA_PRIVATE_ROOT;
assert(profile && basename(profile).startsWith("test-profile-"));
const folder = join(profile, "connections");
fs.mkdirSync(folder, { mode: 0o700 });
const { a: h } = await enroll("hse", env.HSE_PASS, randomUUID());
const operator = "qa-" + randomUUID(),
  password = randomUUID();
const { org, period } = await h.call(
  "/companies",
  {
    companyName: "Test Export",
    tax: "1234567890",
    operator,
    password,
    facility: "QA plant",
    profile: {
      year: 2026,
      expected: ["DO"],
      address: "QA street",
      representative: "QA representative",
      boundary: "QA boundary",
      infrastructure: "Plant",
    },
  },
  201,
);
const { a: e } = await enroll(operator, password, randomUUID());
const url = "/v1/orgs/" + org + "/periods/" + period + "/supplement";
const share = join(profile, "shared");
fs.mkdirSync(share);
const settings = {
  share,
  shareKey: randomBytes(32).toString("hex"),
  factors: { url: "file:///not-allowed" },
};
fs.writeFileSync(join(folder, org + ".json"), JSON.stringify(settings), {
  mode: 0o600,
});
const disabled = { sap: false, invoices: false, factors: false, share: false };
assert.deepEqual(await e.call(url + "/connections"), disabled);
await e.call(url + "/connections/template", undefined, 403);
const config = await h.call(url + "/connections/template");
assert.equal(config.shareKey, "");
assert.equal(config.factors.enabled, false);
assert.equal(config.invoices.enabled, false);
assert.equal(config.sap.enabled, false);
assert.equal(config.shareEnabled, false);
assert.equal(
  (await h.call(url + "/factors", undefined, 422)).code,
  "NOT_CONFIGURED",
);
await h.call(url + "/sync", undefined, 422);
settings.shareEnabled = true;
settings.factors.enabled = true;
fs.writeFileSync(join(folder, org + ".json"), JSON.stringify(settings));
assert.deepEqual(await e.call(url + "/connections"), {
  sap: false,
  invoices: false,
  factors: true,
  share: true,
});
console.log(
  "PASS local-only defaults, template isolation, selective opt-in without restart",
);
await e.call(url + "/factors", undefined, 422);
assert.equal((await h.call(url + "/sync")).packet, null);
const row = {
  kind: "CBAM",
  code: "OUTPUT",
  reference: "QA-10",
  name: "QA product",
  date: "2026-01-01",
  product: "P1",
  unit: "t",
  quantity: "90",
  basis: "QA verification",
  note: "25232100",
};
await e.call(url, {
  action: "SUBMIT",
  revision: 0,
  reason: "Report",
  items: [row],
});
await h.call(url, { action: "ACCEPT", revision: 1, reason: "Reviewed" });
const { digest } = await h.call(url + "/sync", { previous: "", revision: 2 });
await h.call(url + "/sync", { previous: "", revision: 2 }, 409);
await e.call(url + "/sync", { previous: digest, revision: 2 }, 403);
const { packet } = await e.call(url + "/sync");
assert.equal(packet.digest, digest);
assert.equal(packet.items[0].name, row.name);
const files = fs.readdirSync(share).filter((f) => f.endsWith(".clsync"));
assert.equal(files.length, 1);
assert(!fs.readFileSync(join(share, files[0])).includes("QA product"));
assert.equal(
  (await h.call(url + "/export/2/cbam", undefined, 422)).code,
  "TEMPLATE_MISSING",
);
if (process.env.QA_EU_TEMPLATE) {
  fs.copyFileSync(process.env.QA_EU_TEMPLATE, join(folder, "CBAM-2026.xlsx"));
  const result = await h.call(url + "/export/2/cbam");
  assert(
    result.length > 6_000_000 && result.subarray(0, 2).toString() === "PK",
  );
  console.log(
    "PASS EU operator file prefill via approved business revision and offline template",
  );
}
console.log(
  "PASS business MFA, encrypted shared folder, stale conflict, reviewer role, secret isolation and invalid provider",
);
