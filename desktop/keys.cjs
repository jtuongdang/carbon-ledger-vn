// Keep the live key file bound to this OS account only after a verified portable backup.
const fs = require("node:fs");
const { join } = require("node:path");
const { randomUUID } = require("node:crypto");
let storage;
function configure(provider) {
  storage = provider;
}
function available() {
  return storage?.isEncryptionAvailable() === true;
}
function read(file) {
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!data.sealed) return data;
  try {
    if (!available()) throw Error("Key store is unavailable");
    return JSON.parse(
      storage.decryptString(Buffer.from(data.sealed, "base64")),
    );
  } catch (cause) {
    // The app may have been re-signed, moved to another account, or refused access.
    throw Object.assign(
      Error(
        "Không mở được khóa của sổ trong kho khóa hệ điều hành. Hãy mở khóa, cho phép CarbonLedger VN truy cập, hoặc phục hồi bản sao.",
        { cause },
      ),
      { code: "KEYS_LOCKED" },
    );
  }
}
function protectedFile(file) {
  return Boolean(JSON.parse(fs.readFileSync(file, "utf8")).sealed);
}
function write(file, config, protect) {
  const tmp = file + "." + randomUUID();
  let value = JSON.stringify(config);
  if (protect) {
    if (!available()) throw Error("Kho khóa hệ điều hành chưa sẵn sàng.");
    const encrypted = storage.encryptString(value);
    if (storage.decryptString(encrypted) !== value)
      throw Error("Không xác minh được khóa.");
    value = JSON.stringify({ sealed: encrypted.toString("base64") });
  }
  try {
    fs.writeFileSync(tmp, value, { mode: 0o600, flag: "wx", flush: true });
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}
function protect(home) {
  const file = join(home, "keys.json");
  if (!protectedFile(file)) write(file, read(file), true);
}
module.exports = { configure, available, read, protectedFile, write, protect };
