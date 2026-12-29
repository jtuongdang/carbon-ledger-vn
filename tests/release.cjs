const { digest, update } = require("../desktop/entitlement.cjs");
const crypto = require("node:crypto"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const version = require("../desktop/package.json").version;
async function verify() {
  for (const [suffix, platform] of [
    ["arm64.dmg", "darwin-arm64"],
    ["win-x64.exe", "win32-x64"],
  ]) {
    const file = "desktop/release/CarbonLedger-VN-" + version + "-" + suffix;
    const { body, signature } = JSON.parse(
      fs.readFileSync(file + ".clupdate", "utf8"),
    );
    assert(
      crypto.verify(
        null,
        Buffer.from(body),
        fs.readFileSync("desktop/issuer.pub"),
        Buffer.from(signature, "base64"),
      ),
    );
    const data = JSON.parse(body);
    assert.equal(data.product, "vn.carbonledger.desktop");
    assert.equal(data.type, "update");
    assert.equal(data.version, version);
    assert.equal(data.platform, platform);
    assert.equal(data.sha256, await digest(file));
    assert.equal(
      fs.readFileSync(file + ".sha256", "utf8").split(" ")[0],
      data.sha256,
    );
    if (process.platform + "-" + process.arch === platform)
      assert.equal(await update(file, "1.3.0"), version);
    console.log("PASS signed update manifest", suffix, data.sha256);
  }
}
verify();
