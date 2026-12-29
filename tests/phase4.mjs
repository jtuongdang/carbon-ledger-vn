import { session } from "./client.mjs";
import { createHash } from "node:crypto";
import { writeFileSync, mkdirSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
const h = await session("hse"),
  a = await session("auditor");
const site = (await h.call(h.org() + "/facilities")).find(
  (s) => s.code === "TEST01" && s.start === "2026-01-01",
);
assert.ok(site.run);
const path = h.org() + "/runs/" + site.run;
const { grant } = await h.call(
  path + "/grants",
  { subject: a.user, hours: 2, allowOriginal: false },
  201,
);
const link = "/review/" + h.clients[0].id + "/" + grant;
const redacted = await a.call(link);
assert.equal(redacted.entries.length, 60);
await a.call(
  link + "?document=" + redacted.entries[0].document_id,
  undefined,
  403,
);
await a.call(h.org() + "/facilities", undefined, 404);
await h.call(h.org() + "/grants/" + grant + "/revoke", {});
await a.call(link, undefined, 404);
const grant2 = await h.call(
  path + "/grants",
  { subject: a.user, hours: 1, allowOriginal: true },
  201,
);
const original = await a.call(
  "/review/" +
    h.clients[0].id +
    "/" +
    grant2.grant +
    "?document=" +
    redacted.entries[0].document_id,
);
assert.equal(
  createHash("sha256").update(original).digest("hex"),
  redacted.entries[0].hash,
);
await h.call(h.org() + "/grants/" + grant2.grant + "/revoke", {});
const kinds = ["VN06_DOCX", "VN06_XLSX", "CBAM_XLSX", "EVIDENCE_ZIP"];
for (const kind of kinds) {
  const first = await h.call(path + "/exports", { kind }, [202, 200]);
  const second = await h.call(path + "/exports", { kind });
  assert.equal(first.id, second.id);
  if (first.status === "DEAD")
    await h.call(h.org() + "/jobs/" + first.id + "/retry", {});
}
let jobs;
for (let i = 0; i < 120; i++) {
  jobs = await h.call(path + "/exports");
  assert.equal(jobs.length, 4);
  if (
    jobs.every((j) => j.status === "DONE") ||
    jobs.some((j) => j.status === "DEAD")
  )
    break;
  await wait(1000);
}
const dir = process.env.OUT || "fixtures/generated/reports";
mkdirSync(dir, { recursive: true });
for (const job of jobs) {
  assert.equal(job.status, "DONE", JSON.stringify(job));
  const bytes = await h.call(h.org() + "/exports/" + job.id);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), job.hash);
  writeFileSync(
    dir + "/" + job.kind + "." + job.kind.split("_")[1].toLowerCase(),
    bytes,
  );
}
const audit = await h.call(h.org() + "/audit/verify");
assert.ok(audit.count > 0);
const events = await h.call(h.org() + "/audit/events");
assert.equal(events[0].hash, audit.head);
assert.equal(
  (await h.call(h.org() + "/audit/events?action=LOCK"))[0].target,
  site.run,
);
await (await session("editor")).call(h.org() + "/audit/events", undefined, 403);
assert.equal(
  (await h.call(h.org() + "/audit/events?before=" + events[0].seq))[0].seq,
  events[0].seq - 1,
);
console.log(
  "PASS 4: grants, redaction, revocation, retry-safe exports, 4 artifact hashes, audit chain",
  audit.count,
);
