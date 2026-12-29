// Run once from repository root. Never restore into an existing desktop ledger.
const fs = require("node:fs");
const { join, resolve } = require("node:path");
const { execFileSync } = require("node:child_process");
const { start, generate } = require("../desktop/native.cjs");
const assert = require("node:assert/strict");
process.umask(0o077);
const dest = join(
  require("node:os").homedir(),
  "Library/Application Support/CarbonLedger VN Desktop/ledger",
);
const root = resolve(".native/runtime");
async function migrate() {
  assert(
    !fs.existsSync(dest),
    "Existing desktop ledger, refusing to overwrite",
  );
  fs.mkdirSync(resolve(dest, ".."), { recursive: true });
  const temp = fs.mkdtempSync(dest + "-import-");
  const stage = fs.mkdtempSync(resolve(".native/import-"));
  const dump = join(stage, "db.dump");
  const config = generate();
  const old = Object.fromEntries(
    fs
      .readFileSync(".env", "utf8")
      .trim()
      .split(/\r?\n/)
      .map((s) => s.split("=")),
  );
  for (const key of [
    "PACK_KEY",
    "MFA_KEY",
    "HSE_PASS",
    "AUDITOR_PASS",
    "EDITOR_PASS",
    "CONSULTANT_PASS",
  ]) {
    assert(old[key]);
    config[key] = old[key];
  }
  const docker = (args, stdio = "inherit") =>
    execFileSync("docker", args, { stdio });
  try {
    const fd = fs.openSync(dump, "wx", 0o600);
    try {
      docker(
        [
          "compose",
          "exec",
          "-T",
          "postgres",
          "pg_dump",
          "-U",
          "postgres",
          "-Fc",
          "-d",
          "carbon",
          "--exclude-table-data=ledger.local_sessions",
        ],
        ["ignore", fd, "inherit"],
      );
    } finally {
      fs.closeSync(fd);
    }
    fs.writeFileSync(
      join(stage, "storage.env"),
      "STORE_KEY=" + config.STORE_KEY + "\n",
    );
    docker([
      "run",
      "--rm",
      "--network",
      "carbonledger-vn_default",
      "--env-file",
      ".env",
      "--env-file",
      join(stage, "storage.env"),
      "-v",
      resolve(".native/transfer") + ":/tool:ro",
      "-v",
      stage + ":/out",
      "mcr.microsoft.com/dotnet/aspnet:10.0",
      "dotnet",
      "/tool/Transfer.dll",
    ]);
    fs.writeFileSync(join(temp, "keys.json"), JSON.stringify(config));
    if (fs.existsSync(join(stage, "files")))
      fs.cpSync(join(stage, "files"), join(temp, "files"), { recursive: true });
    const app = await start(root, temp, {
      provision: async ({ sql, run }) => {
        const roleFile = join(stage, "roles.sql");
        fs.writeFileSync(
          roleFile,
          "CREATE ROLE ledger_api NOLOGIN NOSUPERUSER NOBYPASSRLS;\n" +
            fs
              .readFileSync(join(root, "sql/base.sql"), "utf8")
              .split("\n")
              .filter(
                (x) =>
                  x.startsWith("\\getenv") || x.includes("ROLE carbon_app"),
              )
              .join("\n"),
        );
        await sql("-f", roleFile);
        await run(
          "pg_restore",
          "--exit-on-error",
          "--no-owner",
          "-d",
          "carbon",
          dump,
        );
        const inventory = (
          await sql(
            "-Atc",
            "SELECT object_key,version_id,encode(sha256,'hex') FROM ledger.evidence_documents UNION SELECT object_key,version_id,encode(sha256,'hex') FROM ledger.report_exports ORDER BY 1,2",
          )
        ).stdout;
        assert(
          inventory.trim() ===
            fs.readFileSync(join(stage, "inventory"), "utf8").trim(),
          "Inventory mismatch",
        );
        assert.equal(
          (
            await sql("-Atc", "select count(*) from ledger.local_sessions")
          ).stdout.trim(),
          "0",
        );
      },
    });
    try {
      const status = await fetch(app.origin + "/api/setup", {
        headers: { "X-Desktop": app.token },
      });
      assert.equal((await status.json()).required, false);
    } finally {
      await app.close();
    }
    assert(!fs.existsSync(dest));
    fs.renameSync(temp, dest);
    console.log(
      "PASS restored database, verified all versions, no active sessions",
    );
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
migrate().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
