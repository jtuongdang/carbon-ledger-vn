// Simulate two OS accounts; real OS encryption is provided only by Electron.
const fs = require("node:fs");
const { join, resolve } = require("node:path");
const { randomUUID } = require("node:crypto");
const assert = require("node:assert/strict");
const keys = require("../desktop/keys.cjs");
const vault = require("../desktop/vault.cjs");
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
  assert.throws(() => keys.read(file), /wrong account/);
  await vault.restore(home, image, password, root);
  assert(keys.protectedFile(file));
  assert.deepEqual(await state(home), previous);
  keys.configure(owner);
  assert.throws(() => keys.read(file), /wrong account/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(
    "PASS protected keys, portable backup and rebinding between simulated OS accounts",
  );
}
test().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
