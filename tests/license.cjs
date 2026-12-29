const { strict: assert } = require("node:assert"),
  fs = require("node:fs"),
  { join } = require("node:path"),
  crypto = require("node:crypto");
const {
  device,
  product,
  license,
  update,
  digest,
} = require("../desktop/entitlement.cjs");
const dir = fs.mkdtempSync(".native/license-");
const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
function signed(v) {
  const body = JSON.stringify({ product, ...v });
  return JSON.stringify({
    body,
    signature: crypto
      .sign(null, Buffer.from(body), privateKey)
      .toString("base64"),
  });
}
async function test() {
  const id = device(dir);
  assert.equal(device(dir), id);
  const data = {
    type: "license",
    customer: "Nhà máy thử",
    until: "2099-10-31",
    id,
  };
  const raw = signed(data);
  assert.equal(license(raw, id, publicKey).customer, data.customer);
  assert.throws(() => license(raw.replace("thử", "giả"), id, publicKey));
  assert.throws(() => license(raw, id.split("").reverse().join(""), publicKey));
  assert.throws(() =>
    license(signed({ ...data, until: "2020-10-01" }), id, publicKey),
  );
  assert.throws(() => license(raw, id));
  const file = join(dir, "demo.dmg");
  fs.writeFileSync(file, "QA");
  fs.writeFileSync(
    file + ".clupdate",
    signed({
      type: "update",
      platform: "darwin-arm64",
      version: "1.10.0",
      sha256: await digest(file),
    }),
  );
  assert.equal(await update(file, "1.9.0", publicKey), "1.10.0");
  await assert.rejects(update(file, "1.10.1", publicKey));
  fs.appendFileSync(file, "X");
  await assert.rejects(update(file, "1.9.0", publicKey));
  console.log(
    "PASS offline license, installation id, wrong key, expiry, modified payload, signed update, downgrade and corrupted media",
  );
}
test().finally(() => fs.rmSync(dir, { recursive: true, force: true }));
