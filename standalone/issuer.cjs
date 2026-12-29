// Local publisher tooling. No private key material belongs under desktop/.
const fs = require("node:fs"),
  { join } = require("node:path"),
  crypto = require("node:crypto");
const {
  product,
  license,
  digest,
  newer,
} = require("../desktop/entitlement.cjs");
const dir = join(
  require("node:os").homedir(),
  ".local/share/CarbonLedger-Issuer",
);
const secret = join(dir, "issuer.pem"),
  pub = join(__dirname, "../desktop/issuer.pub");
const [mode, a, b, c, d] = process.argv.slice(2);
function write(file, data) {
  fs.writeFileSync(file, data, { flag: "wx", mode: 0o600 });
}
async function main() {
  if (mode === "init") {
    if (fs.existsSync(pub) || fs.existsSync(secret))
      throw Error("Issuer already exists");
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
    write(secret, privateKey.export({ format: "pem", type: "pkcs8" }));
    write(pub, publicKey.export({ format: "pem", type: "spki" }));
    return;
  }
  const privateKey = fs.readFileSync(secret);
  function issue(data) {
    const body = JSON.stringify({ product, type: mode, ...data });
    const sig = crypto.sign(null, Buffer.from(body), privateKey);
    if (!crypto.verify(null, Buffer.from(body), fs.readFileSync(pub), sig))
      throw Error("Wrong issuer");
    return JSON.stringify({ body, signature: sig.toString("base64") });
  }
  if (mode === "license") {
    const raw = issue({ id: a, customer: b, until: c });
    license(raw, a);
    write(d, raw);
  } else if (mode === "update" && newer(b, "0.0.0") && /\.(exe|dmg)$/.test(a)) {
    write(
      a + ".clupdate",
      issue({
        platform: a.endsWith(".exe") ? "win32-x64" : "darwin-arm64",
        version: b,
        sha256: await digest(a),
      }),
    );
  } else
    throw Error(
      "Use init | license ID CUSTOMER YYYY-MM-DD FILE.clvn | update FILE VERSION",
    );
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
