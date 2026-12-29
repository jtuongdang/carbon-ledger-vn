import { randomUUID, randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import fs from "node:fs";
import { join, basename } from "node:path";
import { createServer } from "node:net";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import { file, invoice } from "./client.mjs";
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
// A provider that accepts the connection and then stays silent.
const waiting = [];
const silent = createServer((socket) => {
  socket.on("error", () => {});
  waiting.push(socket);
});
silent.listen(0, "127.0.0.1");
await once(silent, "listening");
fs.writeFileSync(
  join(folder, org + ".json"),
  JSON.stringify({
    ...settings,
    invoices: {
      url: "https://127.0.0.1:" + silent.address().port + "/{number}",
      format: "xml",
      enabled: true,
    },
  }),
);
let answered = false;
const pending = h
  .call(url + "/invoice", { source: "INVOICE", number: "HD-1" }, 502)
  .finally(() => (answered = true));
while (!waiting.length) await wait(50);
const began = Date.now();
await e.call(url, { action: "PREVIEW", revision: 0, items: [], reason: "QA" });
const facility = (await e.call("/v1/orgs/" + org + "/facilities"))[0].id;
await e.call(
  "/v1/orgs/" + org + "/documents?facility=" + facility,
  file("QA.xml", invoice(130, "QA-LOCK")),
  202,
);
const elapsed = Date.now() - began;
assert(!answered && elapsed < 5000, "writes waited " + elapsed + " ms");
for (const socket of waiting) socket.destroy();
silent.close();
assert.equal((await pending).code, "PROVIDER_ERROR");
fs.writeFileSync(join(folder, org + ".json"), JSON.stringify(settings));
console.log(
  "PASS other writes finish while an invoice provider does not answer",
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
