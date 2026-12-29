// Run the existing integration suites against a disposable native ledger.
const { start, generate } = require("../desktop/native.cjs");
const fs = require("node:fs"),
  http = require("node:http"),
  { resolve, join } = require("node:path");
const { spawn } = require("node:child_process"),
  { once } = require("node:events");
const assert = require("node:assert/strict");
const root = resolve(process.env.QA_RUNTIME || ".native/runtime");
const profile=fs.mkdtempSync(resolve(".native/test-profile-"));
const data=join(profile,"ledger");
fs.mkdirSync(data,{mode:0o700});
process.loadEnvFile(".env");
const config = generate();
for (const key of [
  "PACK_KEY",
  "HSE_PASS",
  "EDITOR_PASS",
  "CONSULTANT_PASS",
  "AUDITOR_PASS",
])
  config[key] = process.env[key];
fs.writeFileSync(join(data, "keys.json"), JSON.stringify(config), {
  mode: 0o600,
});
async function main() {
  const app = await start(root, data, {
    provision: async ({ sql }) => {
      for (const path of [
        "phase-0-schema.sql",
        "infra/seed.sql",
        "infra/upgrade.sql",
        "infra/factors.sql",
      ])
        await sql("-f", resolve(path));
    },
  });
  const servers = [];
  try {
    for (const route of ["/", "/api/health", "/internal/next"])
      assert.equal((await fetch(app.origin + route)).status, 403);
    console.log("PASS private desktop and worker headers");
    for (const port of [15176, 15186]) {
      const server = http.createServer((req, res) => {
        const remote = http.request(
          app.origin + req.url,
          {
            method: req.method,
            headers: { ...req.headers, "x-desktop": app.token },
          },
          (response) => {
            res.writeHead(response.statusCode, response.headers);
            response.pipe(res);
          },
        );
        remote.on("error", () => res.destroy());
        req.pipe(remote);
      });
      server.listen(port, "127.0.0.1");
      await once(server, "listening");
      servers.push(server);
    }
    const env = {
      ...process.env,
      API: "http://127.0.0.1:15186",
      UI: "http://127.0.0.1:15176",
      OUT: "fixtures/generated/qa",
      QA_PRODUCTS: "2",
      QA_PRIVATE_ROOT: profile,
    };
    for (const line of process.argv.length > 2
      ? process.argv.slice(2).map((path) => "node " + path)
      : [
          "node tests/phase1.mjs",
          "node tests/phase2.mjs",
          "dotnet run --project tests/EngineTests",
          "python3 tests/golden.py",
          "node tests/failed.mjs",
          "node tests/phase3.mjs",
          "node tests/phase4.mjs",
          "python3 tests/verify_pack.py",
          "node esg-console/e2e.mjs",
          "node esg-console/workflows.mjs",
          "load",
          "node tests/load.mjs",
          "node tests/security.mjs",
          "node tests/business.mjs",
          "python3 tests/business.py",
        ]) {
      console.log(line);
      if (line === "load") {
        await app.sql("-f", resolve("tests/load.sql"));
        continue;
      }
      const [cmd, ...args] = line.split(" ");
      assert.equal(
        (await once(spawn(cmd, args, { env, stdio: "inherit" }), "exit"))[0],
        0,
        line,
      );
    }
  } finally {
    for (const server of servers) server.close();
    await app.close();
  }
  // QA_KEEP giữ lại sổ thử đã tắt, ví dụ để làm QA_LEDGER cho tests/migrate.cjs.
  if (process.env.QA_KEEP) fs.renameSync(data, resolve(process.env.QA_KEEP));
  fs.rmSync(profile, { recursive: true, force: true });
}
main().catch((e) => {
  console.error(e.message, data);
  process.exitCode = 1;
});
