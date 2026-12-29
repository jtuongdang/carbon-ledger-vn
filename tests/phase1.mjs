import { session, file, invoice } from "./client.mjs";
import assert from "node:assert/strict";
const a = await session("editor"),
  c = await session("consultant"),
  h = await session("hse");
assert.equal(a.clients.length, 1);
assert.equal(c.clients.length, 2);
const b = c.org(1);
await a.call(b + "/facilities", undefined, 404);
const facility = (await a.call(a.org() + "/facilities"))[0].id;
const second = (await c.call(b + "/facilities"))[0].id;
await a.call(
  a.org() + "/facilities/" + facility + "/periods",
  { year: 2028 },
  403,
);
await h.call(
  a.org() + "/facilities/" + facility + "/periods",
  { year: 2028 },
  [201, 409],
);
const header = { "Idempotency-Key": crypto.randomUUID() };
const create = a.org() + "/facilities/" + facility + "/periods";
const year = 3000 + Math.floor(Math.random() * 500);
await h.call(create, { year }, 422, header);
const future = 2029;
const created = await h.call(create, { year: future }, [201, 409], header);
if (created.period) {
  assert.deepEqual(
    await h.call(create, { year: future }, 201, header),
    created,
  );
  await h.call(create, { year: future + 1 }, 409, header);
}
const bytes = invoice();
const posted = await Promise.all(
  Array.from({ length: 20 }, () =>
    a.call(
      a.org() + "/documents?facility=" + facility,
      file("p1.xml", bytes),
      [202, 409],
    ),
  ),
);
assert.equal(posted.filter((d) => d.job).length, 1);
assert.equal(new Set(posted.map((d) => d.id)).size, 1);
assert.equal(
  (await a.call(a.org() + "/documents/" + posted[0].id)).toString(),
  bytes,
);
await c.call(b + "/documents/" + posted[0].id, undefined, 404);
await c.call(b + "/documents?facility=" + second, file("p1.xml", bytes), 202);
console.log(
  "PASS 1: permissions, periods, isolation, 20 simultaneous uploads, versioned read",
);
