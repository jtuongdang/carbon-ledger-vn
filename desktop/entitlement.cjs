const fs = require("node:fs"),
  { join } = require("node:path");
const { verify, createHash, randomBytes } = require("node:crypto");
const key = () => fs.readFileSync(join(__dirname, "issuer.pub"));
const product = "vn.carbonledger.desktop";
function expect(ok) {
  if (!ok)
    throw Error("Tệp không hợp lệ, đã bị sửa hoặc không dành cho bản cài này.");
}
function read(path) {
  expect(fs.statSync(path).size < 16384);
  return fs.readFileSync(path, "utf8");
}
function decode(raw, type, publicKey = key()) {
  const { body, signature } = JSON.parse(raw);
  expect(
    typeof body === "string" &&
      body.length <= 8192 &&
      typeof signature === "string",
  );
  expect(
    verify(
      null,
      Buffer.from(body),
      publicKey,
      Buffer.from(signature, "base64"),
    ),
  );
  const data = JSON.parse(body);
  expect(data.product === product && data.type === type);
  return data;
}
function license(raw, id, publicKey) {
  const v = decode(raw, "license", publicKey);
  expect(
    /^[A-F0-9]{32}$/.test(id) &&
      v.id === id &&
      typeof v.customer === "string" &&
      v.customer.trim().length > 0 &&
      v.customer.length <= 140 &&
      !/[\u0000-\u001f\u202a-\u202e]/.test(v.customer),
  );
  expect(
    /^\d{4}-\d\d-\d\d$/.test(v.until) &&
      new Date(v.until).toISOString().slice(0, 10) === v.until,
  );
  if (Date.now() >= Date.parse(v.until) + 86400000)
    throw Error("Giấy phép đã hết hạn.");
  return v;
}
function device(profile) {
  const file = join(profile, "installation.id");
  if (!fs.existsSync(file))
    fs.writeFileSync(file, randomBytes(16).toString("hex").toUpperCase(), {
      flag: "wx",
      mode: 0o600,
    });
  const id = read(file);
  expect(/^[A-F0-9]{32}$/.test(id));
  return id;
}
function newer(next, cur) {
  const parts = (s) => {
    expect(/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(s));
    return s.split(".").map(Number);
  };
  const a = parts(next),
    b = parts(cur);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}
async function digest(file) {
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}
async function update(file, current, publicKey) {
  const data = decode(read(file + ".clupdate"), "update", publicKey);
  expect(
    data.platform === process.platform + "-" + process.arch &&
      file.endsWith(process.platform === "win32" ? ".exe" : ".dmg"),
  );
  if (!newer(data.version, current))
    throw Error("Phiên bản phải mới hơn " + current + ".");
  expect(data.sha256 === (await digest(file)));
  return data.version;
}
module.exports = { product, device, license, read, update, digest, newer };
