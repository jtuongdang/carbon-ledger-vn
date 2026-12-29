const fs = require("node:fs");
const { join, resolve } = require("node:path");
const { randomUUID } = require("node:crypto");
const assert = require("node:assert/strict");
const { start } = require("../desktop/native.cjs");
const { backup, restore } = require("../desktop/vault.cjs");
const dir = fs.mkdtempSync(resolve(".native/backup-"));
const home = join(dir, "ledger"),
  root = resolve(process.env.QA_RUNTIME || ".native/runtime"),
  image = join(
    dir,
    process.platform === "win32" ? "copy.clbackup" : "copy.dmg",
  ),
  password = randomUUID();
async function test() {
  await assert.rejects(start(join(dir, "missing"), home));
  assert.equal(
    fs.existsSync(home),
    false,
    "Interrupted initialization must be retryable",
  );
  const app = await start(root, home);
  try {
    await app.sql("-c", "CREATE TABLE backup_probe AS SELECT 42 AS value");
  } finally {
    await app.close();
  }
  await backup(home, image, password, root);
  fs.writeFileSync(join(home, "marker"), "old");
  await assert.rejects(restore(home, image, "incorrect", root));
  assert(fs.existsSync(join(home, "marker")));
  const old = await restore(home, image, password, root);
  assert(fs.existsSync(join(old, "marker")));
  assert(!fs.existsSync(join(home, "marker")));
  const time = String(Date.now());
  fs.writeFileSync(home + ".restoring", time);
  fs.renameSync(home, home + "-before-" + time);
  const restored = await start(root, home);
  assert(!fs.existsSync(home + ".restoring"));
  try {
    assert.equal(
      (
        await restored.sql("-Atc", "SELECT value FROM backup_probe")
      ).stdout.trim(),
      "42",
    );
  } finally {
    await restored.close();
  }
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(
    "PASS encrypted desktop backup, rejected incorrect password, retained original, restored full database",
  );
}
test().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
