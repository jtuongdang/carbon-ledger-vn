import { session, file } from "./client.mjs";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
const h = await session("hse"),
  c = await session("consultant"),
  base = h.org(1);
const [p, other] = await h.call(base + "/facilities");
const path = base + "/periods/" + p.period;
const pending = async () =>
  (await h.call(path + "/preflight", {})).snapshot.input.profile.pending;
const before = await pending();
const doc = base + "/documents?facility=" + p.id;
const { job } = await h.call(doc, file("failed.xml", "<invalid>"), 202);
const state = async (period) =>
  (await h.call(doc + "&period=" + period)).find((d) => d.job === job);
for (let i = 0; i < 40 && (await state(p.period)).status !== "DEAD"; i++)
  await wait(250);
assert.equal((await state(p.period)).status, "DEAD");
assert.equal(await pending(), before + 1);
const exclude = path + "/jobs/" + job + "/exclude";
await c.call(exclude, { reason: "Test" }, 403);
await h.call(exclude, { reason: "" }, 422);
await h.call(exclude, { reason: "Broken test file" });
assert.equal(await pending(), before);
assert.equal((await state(p.period)).excluded, true);
assert.equal((await state(other.period)).excluded, false);
console.log(
  "PASS failed evidence: close blocked, HSE reason and period-limited exclusion",
);
