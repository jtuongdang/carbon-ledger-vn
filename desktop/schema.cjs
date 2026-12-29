// Mốc dữ liệu của sổ, lưu trong tệp `installed`.
// Mốc 1 và 2 lên 3 bằng infra/upgrade.sql. Sau mốc 3, mọi thay đổi lược đồ là một tệp mới
// trong infra/migrations và một dòng trong `migrations`. Sổ đã ở mốc 3 không chạy lại
// upgrade.sql, nên sửa tệp đó sẽ không tới được sổ đang dùng.
const fs = require("node:fs");
const { join, resolve } = require("node:path");
const { randomBytes } = require("node:crypto");
const base = 3;
// { version: 4, file: "004-ten.sql" }. Tệp không được chứa BEGIN, COMMIT hoặc ROLLBACK.
const migrations = [
  { version: 4, file: "004-recovery.sql" },
  { version: 5, file: "005-extension.sql" },
  { version: 6, file: "006-forms.sql" },
];
const latest = () => migrations.at(-1)?.version ?? base;
function refuse(newer) {
  return Object.assign(Error("Unsupported data version"), {
    code: newer ? "NEWER_LEDGER" : "BAD_LEDGER_VERSION",
  });
}
function read(home) {
  const text = fs.readFileSync(join(home, "installed"), "utf8").trim();
  if (!/^[1-9]\d{0,3}$/.test(text)) throw refuse(false);
  const version = Number(text);
  if (version > latest()) throw refuse(true);
  return version;
}
function stamp(home, version) {
  const next = join(home, "installed-" + randomBytes(16).toString("hex"));
  fs.writeFileSync(next, version + "\n", {
    mode: 0o600,
    flag: "wx",
    flush: true,
  });
  fs.renameSync(next, join(home, "installed"));
  return version;
}
// `sql` chạy psql trên sổ và dừng ở lỗi đầu tiên.
async function upgrade(home, root, sql) {
  let version = read(home);
  if (version < base) {
    await sql("-f", join(root, "sql/upgrade.sql"));
    version = stamp(home, base);
  }
  const query = async (text) => (await sql("-Atc", text)).stdout.trim();
  // Bảng này ghi cùng giao dịch với từng bước, nên nếu dừng giữa lúc commit và lúc
  // ghi mốc thì lần mở sau không chạy lại bước đó.
  const tracked =
    (await query(
      "SELECT to_regclass('ledger.schema_migrations') IS NOT NULL",
    )) === "t";
  const applied = tracked
    ? (await query("SELECT version FROM ledger.schema_migrations"))
        .split("\n")
        .filter(Boolean)
        .map(Number)
    : [];
  if (applied.some((done) => done > latest())) throw refuse(true);
  for (const step of migrations) {
    if (step.version <= version) {
      if (!applied.includes(step.version)) throw refuse(false);
      continue;
    }
    if (!applied.includes(step.version))
      await sql(
        "--single-transaction",
        "-c",
        "CREATE TABLE IF NOT EXISTS ledger.schema_migrations(version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
        "-f",
        resolve(root, "sql/migrations", step.file),
        "-c",
        "INSERT INTO ledger.schema_migrations(version) VALUES(" +
          step.version +
          ")",
      );
    version = stamp(home, step.version);
  }
}
module.exports = { migrations, latest, read, upgrade };
