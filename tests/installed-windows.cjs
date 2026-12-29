// Run from a checkout with Node, npm ci in esg-console, generated fixtures and the installed x64 app.
// The suites create isolated profiles. Do not use an existing customer ledger as QA_LEDGER.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { join, resolve } = require("node:path");
const { execFileSync } = require("node:child_process");
if (process.platform !== "win32" || process.arch !== "x64")
  throw Error("Requires a Windows x64 test machine");
process.chdir(resolve(__dirname, ".."));
const folder =
  process.argv[2] ||
  join(process.env.LOCALAPPDATA, "Programs", "CarbonLedger VN");
const env = {
  ...process.env,
  QA_RUNTIME: join(folder, "resources", "runtime"),
  QA_APP: join(folder, "CarbonLedger VN.exe"),
};
delete env.QA_KEEP;
delete env.QA_LEDGER;
delete env.QA_IMAGE;
for (const file of [
  env.QA_APP,
  join(env.QA_RUNTIME, "jobs", "python.exe"),
  join(env.QA_RUNTIME, "sql", "migrations", "004-recovery.sql"),
  join(env.QA_RUNTIME, "sql", "migrations", "005-extension.sql"),
])
  assert(fs.existsSync(file), file);
fs.mkdirSync(".native", { recursive: true });
for (const script of [
  "esg-console/first-use.mjs",
  "tests/vault.cjs",
  "tests/keys.cjs",
  "tests/emergency.cjs",
  "tests/migrate.cjs",
  "tests/failure.cjs",
  "tests/recovery.cjs",
]) {
  execFileSync(process.execPath, [script], { env, stdio: "inherit" });
}
const sample = resolve(".native/invoice.png");
assert(
  fs.existsSync(sample),
  "Provide the synthetic invoice OCR image in .native/invoice.png",
);
execFileSync(process.execPath, ["tests/recovery.cjs"], {
  env: { ...env, QA_IMAGE: sample },
  stdio: "inherit",
});
console.log(
  "PASS Windows installed runtime, first login, OTP, upgrades, recovery and OCR",
);
