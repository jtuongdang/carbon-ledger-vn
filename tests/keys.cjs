// Simulate two OS accounts; real OS encryption is provided only by Electron.
const fs = require("node:fs");
const { join, resolve } = require("node:path");
const { randomUUID } = require("node:crypto");
const assert = require("node:assert/strict");
const keys = require("../desktop/keys.cjs");
const vault = require("../desktop/vault.cjs");
const { start } = require("../desktop/native.cjs");
const { seed, state, root } = require("./ledger.cjs");
function account() {
  const ring = new Map();
  return {
    isEncryptionAvailable: () => true,
    encryptString(value) {
      const token = randomUUID();
      ring.set(token, value);
      return Buffer.from(token);
    },
    decryptString(token) {
      if (!ring.has(token.toString())) throw Error("wrong account");
      return ring.get(token.toString());
    },
  };
}
async function test() {
  const dir = fs.mkdtempSync(resolve(".native/key-test-"));
  const home = join(dir, "ledger"),
    file = join(home, "keys.json");
  const password = randomUUID(),
    image = join(dir, "copy.clbackup");
  await seed(home);
  const previous = await state(home);
  const owner = account();
  keys.configure(owner);
  keys.protect(home);
  assert(keys.protectedFile(file));
  assert(!fs.readFileSync(file, "utf8").includes("STORE_KEY"));
  assert.deepEqual(await state(home), previous);
  await vault.backup(home, image, password, root);
  keys.configure(account());
  const refused = (error) =>
    error.code === "KEYS_LOCKED" && /kho khóa/.test(error.message);
  assert.throws(() => keys.read(file), refused);
  // The startup dialog needs the code to explain what to do.
  await assert.rejects(start(root, home), refused);
  await vault.restore(home, image, password, root);
  assert(keys.protectedFile(file));
  assert.deepEqual(await state(home), previous);
  keys.configure(owner);
  assert.throws(() => keys.read(file), refused);
  // Key store down: the copy is good, so the user decides instead of being locked out.
  for (const broken of [
    { isEncryptionAvailable: () => false },
    {
      ...account(),
      encryptString() {
        throw Error("access denied");
      },
    },
  ]) {
    keys.configure(broken);
    const before = fs.readFileSync(file, "utf8");
    const attempt = (allow) =>
      vault.restore(home, image, password, root, allow);
    await assert.rejects(attempt(), /Kho khóa chưa sẵn sàng/);
    await assert.rejects(
      attempt(async () => false),
      /Kho khóa chưa sẵn sàng/,
    );
    assert.equal(fs.readFileSync(file, "utf8"), before);
    let asked = 0;
    await attempt(async () => ++asked === 1);
    assert.equal(asked, 1);
    assert(!keys.protectedFile(file));
    if (process.platform !== "win32")
      assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.deepEqual(await state(home), previous);
    // A ledger that was never sealed loses nothing, so there is no question.
    await attempt(() => assert.fail("unexpected question"));
    keys.configure(account());
    keys.protect(home);
  }
  // A damaged key file must not stop recovery either.
  fs.writeFileSync(file, "damaged");
  await vault.restore(home, image, password, root);
  assert.deepEqual(await state(home), previous);
  console.log(
    "PASS refused key store reports KEYS_LOCKED and restore asks before leaving keys unsealed",
  );
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(
    "PASS protected keys, portable backup and rebinding between simulated OS accounts",
  );
}
test().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
