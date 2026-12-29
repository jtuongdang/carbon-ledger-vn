const fs = require("node:fs");
const { join, resolve } = require("node:path");
const { randomUUID } = require("node:crypto");
const { start } = require("../desktop/native.cjs");
const { backup, restore } = require("../desktop/vault.cjs");
const assert = require("node:assert/strict");
const dir = fs.mkdtempSync(resolve(".native/upgrade-"));
const home = join(dir, "ledger"),
  image = join(dir, "archived.clbackup"),
  password = randomUUID();
const source = process.env.QA_LEDGER,
  root = process.env.QA_RUNTIME || resolve(".native/runtime");
async function check() {
  const candidate = await start(root, home, { checkOnly: true });
  try {
    assert.deepEqual(candidate.counts, { documents: 45, reports: 4 });
  } finally {
    await candidate.close();
  }
}
async function run() {
  assert(source && !fs.existsSync(join(source, "db/postmaster.pid")));
  fs.cpSync(source, home, { recursive: true });
  fs.chmodSync(join(home, "db"), 0o700);
  await check();
  await backup(home, image, password, root);
  const content = fs.readdirSync(join(home, "files"))[0];
  fs.unlinkSync(join(home, "files", content));
  await assert.rejects(check(), /thiếu hoặc hỏng/);
  await restore(home, image, password, root);
  await check();
  console.log(
    "PASS upgrade copy with all 49 object versions, missing file detection and encrypted restore",
  );
}
run()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => {
    if (!fs.existsSync(join(home, "db/postmaster.pid")))
      fs.rmSync(dir, { recursive: true, force: true });
  });
