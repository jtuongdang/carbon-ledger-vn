const assert = require("node:assert/strict");
const fs = require("node:fs");
const { join, resolve } = require("node:path");
const { execFileSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { root, seed, state } = require("./ledger.cjs");
const { restore, sweep } = require("../desktop/vault.cjs");
async function test() {
  const dir = fs.mkdtempSync(resolve(".native/legacy-"));
  const home = join(dir, "ledger"),
    image = join(dir, "old.dmg");
  const mount = join(fs.mkdtempSync(join(dir, "restore-")), "source");
  const password = randomUUID();
  const disk = (...args) =>
    execFileSync("/usr/bin/hdiutil", args, { input: password + "\0" });
  fs.mkdirSync(mount, { mode: 0o700 });
  await seed(home);
  const before = await state(home);
  disk(
    "create",
    "-quiet",
    "-encryption",
    "AES-256",
    "-stdinpass",
    "-srcfolder",
    home,
    "-format",
    "UDZO",
    "-volname",
    "CarbonLedger Backup",
    image,
  );
  disk(
    "attach",
    "-readonly",
    "-nobrowse",
    "-noautoopen",
    "-mountpoint",
    mount,
    "-stdinpass",
    image,
  );
  try {
    assert(fs.existsSync(join(mount, "keys.json")));
    sweep(home);
    assert(!fs.existsSync(mount));
  } finally {
    if (fs.existsSync(join(mount, "keys.json"))) disk("detach", mount);
  }
  await restore(home, image, password, root);
  assert.deepEqual(await state(home), before);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(
    "PASS detached leftover image and restored a legacy encrypted Mac backup",
  );
}
if (process.platform === "darwin")
  test().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
