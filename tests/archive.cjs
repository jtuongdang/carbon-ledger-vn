const fs = require("node:fs"),
  { join, resolve } = require("node:path"),
  assert = require("node:assert/strict");
const { copy } = require("../desktop/archive.cjs");
const dir = fs.mkdtempSync(resolve(".native/backup-portable-")),
  home = join(dir, "Sổ hiện tại"),
  target = join(dir, "Sổ sao"),
  backup = join(dir, "test.clbackup");
const pwd = require("node:crypto").randomUUID();
async function test() {
  fs.mkdirSync(join(home, "db/empty"), { recursive: true });
  fs.writeFileSync(join(home, "installed"), "3");
  fs.writeFileSync(join(home, "keys.json"), JSON.stringify({ STORE_KEY: "QA" }));
  fs.writeFileSync(join(home, "db/test"), "Nội dung bảo mật");
  await copy(null, home, backup, pwd, false);
  await assert.rejects(copy(null, target, backup, "wrong", true));
  assert(!fs.existsSync(target));
  await copy(null, target, backup, pwd, true);
  assert.equal(
    fs.readFileSync(join(target, "db/test"), "utf8"),
    "Nội dung bảo mật",
  );
  assert(fs.statSync(join(target, "db/empty")).isDirectory());
  fs.appendFileSync(backup, "X");
  await assert.rejects(copy(null, target, backup, pwd, true));
  console.log(
    "PASS portable backup round trip, wrong password and tamper rejection",
  );
}
test().finally(() => fs.rmSync(dir, { recursive: true, force: true }));
