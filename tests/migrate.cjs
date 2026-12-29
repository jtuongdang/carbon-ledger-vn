// Nâng cấp sổ: cài mới, nâng cấp từ mốc cũ, chạy lại, lỗi và ngắt giữa chừng, phục hồi.
// Chỉ dùng sổ tạm trong .native. QA_LEDGER (tùy chọn) là một sổ QA đã tắt, được sao ra
// trước khi thử; nếu thiếu, bài thử tự tạo sổ tổng hợp có một chứng từ mã hóa.
const fs = require("node:fs");
const { join, resolve } = require("node:path");
const { randomUUID } = require("node:crypto");
const { spawn } = require("node:child_process");
const assert = require("node:assert/strict");
const schema = require("../desktop/schema.cjs");
const {
  root,
  open,
  state,
  seed,
  kill,
  archiveRuntime,
} = require("./ledger.cjs");
const current = schema.latest(),
  next = current + 1;
const stampOf = (home) =>
  Number(fs.readFileSync(join(home, "installed"), "utf8"));

async function withStep(file, run) {
  schema.migrations.push({ version: next, file });
  try {
    return await run();
  } finally {
    schema.migrations.pop();
  }
}
const has = (ask, table) =>
  ask("SELECT to_regclass('ledger." + table + "') IS NOT NULL");

// Tiến trình con mở sổ với một bước chạy chậm, để tiến trình cha giết cả nhóm.
// Tiến trình con mở sổ với một bước chạy chậm, để tiến trình cha giết cả nhóm.
async function powerLoss(home, file, marker) {
  const child = spawn(process.execPath, [__filename, "open", home, file], {
    stdio: "ignore",
    detached: true,
    env: { ...process.env, QA_RUNTIME: root },
  });
  await kill(child, marker, home);
}

async function test() {
  const listed = schema.migrations.map((step) => step.file);
  assert.deepEqual(
    fs
      .readdirSync("infra/migrations")
      .filter((name) => name.endsWith(".sql"))
      .sort(),
    listed,
    "Every file in infra/migrations must be listed in desktop/schema.cjs, in order",
  );
  schema.migrations.forEach((step, i) => {
    assert.equal(step.version, 4 + i);
    assert(
      !/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im.test(
        fs.readFileSync(join("infra/migrations", step.file), "utf8"),
      ),
      step.file + " must not manage its own transaction",
    );
  });

  fs.mkdirSync(".native", { recursive: true });
  const dir = fs.mkdtempSync(resolve(".native/migrate-"));
  const home = join(dir, "ledger");
  const step = (name, text) => {
    const file = join(dir, name);
    fs.writeFileSync(file, text);
    return file;
  };
  const marker = join(dir, "started");
  const table = "CREATE TABLE ledger.qa_step(x integer);\n";
  const failing = step("failing.sql", table + "SELECT 1/0;\n");
  const slow = step(
    "slow.sql",
    table +
      "\\o '" +
      marker.replace(/\\/g, "/") +
      "'\nSELECT 'started';\n\\o\nSELECT pg_sleep(120);\n",
  );
  const good = step(
    "good.sql",
    table + "INSERT INTO ledger.qa_step VALUES(1);\n",
  );

  const fresh = join(dir, "fresh");
  await open(fresh, async (ask) => {
    assert.equal(
      await has(ask, "schema_migrations"),
      listed.length ? "t" : "f",
    );
  });
  assert.equal(stampOf(fresh), current);
  console.log("PASS fresh install stamps version", current);

  if (process.env.QA_LEDGER) {
    assert(!fs.existsSync(join(process.env.QA_LEDGER, "db/postmaster.pid")));
    fs.cpSync(process.env.QA_LEDGER, home, { recursive: true });
    fs.chmodSync(join(home, "db"), 0o700);
  } else await seed(home);
  const before = await state(home);
  assert(before.files.documents > 0);
  assert.deepEqual(await state(home), before);
  const pristine = join(dir, "pristine");
  fs.cpSync(home, pristine, { recursive: true });
  console.log(
    "PASS reopening changes no row, documents " +
      before.files.documents +
      ", reports " +
      before.files.reports,
  );

  await open(home, async (ask) => {
    await ask(
      "DROP TABLE ledger.extension_versions; DELETE FROM ledger.schema_migrations WHERE version>=5",
    );
  });
  fs.writeFileSync(join(home, "installed"), "4\n");
  assert.deepEqual(await state(home), before);
  console.log("PASS upgrade from 4 installs supplementary ledger");
  // A real v3 ledger has neither the tracking table nor the recovery tables.
  await open(home, async (ask) => {
    await ask(
      "DROP TABLE ledger.recovery_codes,ledger.security_events,ledger.schema_migrations",
    );
  });
  fs.writeFileSync(join(home, "installed"), "3\n");
  assert.deepEqual(await state(home), before);
  assert.equal(stampOf(home), current);
  console.log(
    "PASS upgrade from 3 installs recovery tables and preserves data",
  );

  // Mốc cũ: đưa ràng buộc, chỉ mục và hàm về trạng thái trước upgrade.sql.
  await open(home, async (ask) => {
    await ask(
      "ALTER TABLE ledger.emission_entries DROP CONSTRAINT emission_component_once;" +
        "ALTER TABLE ledger.emission_entries ADD UNIQUE(org_id,run_id,activity_id,segment,basis,gas,component);" +
        "DROP INDEX ledger.activity_by_source;" +
        "CREATE INDEX activity_source ON ledger.activity_records(org_id,period_id,source_key,category);" +
        "CREATE INDEX entries_by_activity ON ledger.emission_entries(org_id,activity_id);" +
        "DROP FUNCTION ledger.onboard(uuid,uuid,text,text,text,text)",
    );
  });
  for (const old of ["2", "1"]) {
    fs.writeFileSync(join(home, "installed"), old + "\n");
    assert.deepEqual(await state(home), before);
    assert.equal(stampOf(home), current);
  }
  await open(home, async (ask) => {
    assert.equal(
      await ask(
        "SELECT count(*) FROM pg_constraint WHERE conname='emission_component_once'",
      ),
      "1",
    );
    assert.equal(
      await ask("SELECT count(*) FROM pg_proc WHERE proname='onboard'"),
      "1",
    );
  });
  console.log("PASS upgrade from stamps 2 and 1 keeps every row");

  await withStep(failing, () => assert.rejects(open(home), /division by zero/));
  assert.equal(stampOf(home), current);
  await open(home, async (ask) => assert.equal(await has(ask, "qa_step"), "f"));
  assert.deepEqual(await state(home), before);
  console.log("PASS failing step rolls back and leaves the stamp");

  await powerLoss(home, slow, marker);
  assert.equal(stampOf(home), current);
  await open(home, async (ask) => assert.equal(await has(ask, "qa_step"), "f"));
  assert.deepEqual(await state(home), before);
  console.log("PASS killed in the middle of a step, ledger reopens unchanged");

  const applied = async (ask) => [
    await ask("SELECT count(*) FROM ledger.qa_step"),
    await ask(
      "SELECT string_agg(version::text,',') FROM ledger.schema_migrations WHERE version>" +
        current,
    ),
  ];
  await withStep(good, async () => {
    await open(home, async (ask) =>
      assert.deepEqual(await applied(ask), ["1", String(next)]),
    );
    assert.equal(stampOf(home), next);
    // Dừng giữa commit và ghi mốc: lần mở sau không được chạy lại bước đó.
    fs.writeFileSync(join(home, "installed"), current + "\n");
    await open(home, async (ask) =>
      assert.deepEqual(await applied(ask), ["1", String(next)]),
    );
    assert.equal(stampOf(home), next);
  });
  assert.deepEqual(await withStep(good, () => state(home)), before);
  console.log("PASS step runs once, also when the stamp was not written");

  await assert.rejects(open(home), { code: "NEWER_LEDGER" });
  assert(!fs.existsSync(join(home, "db/postmaster.pid")));
  fs.writeFileSync(join(home, "installed"), current + "\n");
  await assert.rejects(open(home), { code: "NEWER_LEDGER" });
  console.log("PASS older build refuses a newer ledger");

  await restoreTest(dir, pristine, { good, failing }, before);
  fs.rmSync(dir, { recursive: true, force: true });
}

// Sao lưu rồi phục hồi qua vault.cjs.
async function restoreTest(dir, live, steps, before) {
  const { backup, restore } = require("../desktop/vault.cjs");
  const { root: runtime, extension, emulate } = archiveRuntime(dir);
  const image = join(dir, "copy." + extension),
    password = randomUUID();
  await emulate(async () => {
    await backup(live, image, password, runtime);
    fs.writeFileSync(join(live, "marker"), "current");
    await withStep(steps.failing, () =>
      assert.rejects(
        restore(live, image, password, runtime),
        /division by zero/,
      ),
    );
    assert(fs.existsSync(join(live, "marker")));
    assert.equal(stampOf(live), current);
    console.log("PASS restore with a failing step keeps the current ledger");
    const old = await withStep(steps.good, () =>
      restore(live, image, password, runtime),
    );
    assert(fs.existsSync(join(old, "marker")));
    assert.equal(stampOf(old), current);
    assert.equal(stampOf(live), next);
    fs.writeFileSync(join(old, "installed"), String(next + 1));
    await assert.rejects(
      withStep(steps.good, () =>
        backup(old, join(dir, "newer." + extension), password, runtime),
      ),
      /mới hơn/,
    );
    assert.deepEqual(await withStep(steps.good, () => state(live)), before);
    console.log(
      "PASS restore upgrades the copy before swapping it in, rows and files match",
    );
  });
}

if (process.argv[2] === "open")
  withStep(process.argv[4], () => open(process.argv[3])).catch(() => {
    process.exitCode = 1;
  });
else
  test().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
