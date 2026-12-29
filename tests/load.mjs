import { session } from "./client.mjs";
import assert from "node:assert/strict";
const h = await session("hse");
const period = (await h.call(h.org() + "/facilities")).find(
  (p) => p.code === "TEST01" && p.start === "2027-01-01",
);
const path = h.org() + "/periods/" + period.period;
const times = [];
for (let i = 0; i < 20; i++) {
  const start = performance.now();
  const rows = await h.call(path + "/activities?limit=100&offset=" + i * 500);
  assert.equal(rows.length, 100);
  times.push(performance.now() - start);
}
times.sort((a, b) => a - b);
console.log("p95 for 100 activities (ms)", times[18]);
assert.ok(times[18] < 500);
const pre = await h.call(path + "/preflight", {});
assert.equal(pre.snapshot.input.rows.length, 10000);
assert.deepEqual(pre.snapshot.report.blockers, []);
const start = performance.now();
const run = await h.call(path + "/lock", { reason: "Scale test" }, 201, {
  "If-Match": pre.input_hash,
});
const elapsed = performance.now() - start;
console.log("lock 10000 activities (ms)", elapsed);
assert.ok((await h.call(h.org() + "/runs/" + run.run + "/replay")).match);
assert.ok(elapsed < 10000);
