const { start, generate } = require("../desktop/native.cjs");
const fs = require("node:fs");
const { join, resolve } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const assert = require("node:assert/strict");
const root = resolve(process.env.QA_RUNTIME || ".native/runtime");
const home = fs.mkdtempSync(resolve(".native/recovery-"));
const config = generate();
fs.writeFileSync(join(home, "keys.json"), JSON.stringify(config), {
  mode: 0o600,
});
let app,
  cookie = "";
function call(path, body) {
  const form = body instanceof FormData;
  return fetch(app.origin + "/api" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "X-Carbon": "1",
      "X-Desktop": app.token,
      cookie,
      ...(form ? {} : { "Content-Type": "application/json" }),
    },
    body: form ? body : JSON.stringify(body),
  });
}
async function login() {
  const r = await call("/login", { name: "hse", password: config.HSE_PASS });
  assert.equal(r.status, 200);
  cookie = r.headers.get("set-cookie").split(";")[0];
}
async function test() {
  app = await start(root, home, {
    provision: async ({ sql }) => {
      for (const p of [
        "phase-0-schema.sql",
        "infra/seed.sql",
        "infra/upgrade.sql",
        "infra/factors.sql",
      ])
        await sql("-f", resolve(p));
      await sql(
        "-c",
        "alter table ledger.jobs alter column due_at set default now()+interval '10 seconds'",
      );
    },
  });
  try {
    await login();
    const base = "/v1/orgs/" + (await (await call("/me")).json()).clients[0].id;
    const facility = (await (await call(base + "/facilities")).json())[0].id;
    const form = new FormData();
    const isImage = !!process.env.QA_IMAGE;
    const bytes = fs.readFileSync(
      process.env.QA_IMAGE || "fixtures/generated/EVN01001.pdf",
    );
    form.append("file", new Blob([bytes]), isImage ? "test.png" : "test.pdf");
    const result = await call(base + "/documents?facility=" + facility, form);
    assert.equal(result.status, 202);
    const { id, job } = await result.json();
    const path = base + "/documents/" + id;
    const file = join(home, "files", fs.readdirSync(join(home, "files"))[0]);
    const raw = fs.readFileSync(file);
    assert(!raw.equals(bytes));
    const altered = Buffer.from(raw);
    altered[altered.length - 1] ^= 1;
    assert.deepEqual(await app.inspect(), { documents: 1, reports: 0 });
    fs.writeFileSync(file, altered);
    await assert.rejects(app.inspect(), /thiếu hoặc hỏng/);
    assert.equal((await call(path)).status, 503);
    fs.writeFileSync(file, raw);
    assert.deepEqual(
      Buffer.from(await (await call(path)).arrayBuffer()),
      bytes,
    );
    await app.sql(
      "-c",
      "update ledger.jobs set status='LEASED',lease_id=gen_random_uuid(),due_at=now()+interval '2 seconds'",
    );
    const badLogin = () =>
      call("/login", { name: "editor", password: "incorrect" });
    for (let attempt = 0; attempt < 8; attempt++)
      assert.equal((await badLogin()).status, 401);
    const old = app.token;
    await app.close();
    app = await start(root, home);
    assert.equal(
      (await fetch(app.origin + "/api/me", { headers: { "X-Desktop": old } }))
        .status,
      403,
    );
    assert.equal((await call("/me")).status, 401);
    assert.equal((await badLogin()).status, 429);
    console.log("PASS rate limit persists across restarts");
    await login();
    await app.sql(
      "-c",
      "update ledger.local_sessions set valid_until=now()-interval '1 second'",
    );
    assert.equal((await call("/me")).status, 401);
    console.log("PASS expired session is refused");
    await login();
    for (let i = 0; i < 60; i++) {
      const state = (
        await app.sql(
          "-Atc",
          "select status from ledger.jobs where id='" + job + "'",
        )
      ).stdout.trim();
      if (state === "DONE") break;
      await delay(250);
    }
    const list = await (
      await call(base + "/proposals?facility=" + facility)
    ).json();
    const rows = list.filter((p) => p.document_id === id);
    assert.equal(rows.length, 1);
    assert.equal(Number(rows[0].fields.quantity), 1212);
    if (isImage) assert(rows[0].flags.includes("OCR_CHECK"));
    console.log(
      "PASS",
      isImage ? "OCR review flag" : "PDF",
      "encrypted file tamper detection, token rotation, logout on restart and abandoned lease recovery",
    );
  } finally {
    await app.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
}
test().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
