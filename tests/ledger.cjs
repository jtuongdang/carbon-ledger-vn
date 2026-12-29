// Đồ dùng chung cho các bài thử trên sổ tạm (migrate, failure).
const fs = require("node:fs");
const { join, resolve } = require("node:path");
const { execFileSync } = require("node:child_process");
const { once } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");
const assert = require("node:assert/strict");
const native = require("../desktop/native.cjs");
const root = resolve(process.env.QA_RUNTIME || ".native/runtime");

async function open(home, use = async () => {}) {
  const ledger = await native.start(root, home, { checkOnly: true });
  try {
    const ask = async (text) =>
      (await ledger.sql("-Atc", text)).stdout.trim().replace(/\r/g, "");
    return await use(ask, ledger);
  } finally {
    await ledger.close();
  }
}
// Số dòng và mã băm nội dung của từng bảng, cùng kết quả kiểm tra SHA-256 các tệp.
function state(home) {
  return open(home, async (ask, ledger) => {
    const tables = await ask(
      "SELECT tablename FROM pg_tables WHERE schemaname='ledger' AND tablename NOT IN ('schema_migrations','qa_step') ORDER BY 1",
    );
    const rows = {};
    for (const table of tables.split("\n"))
      rows[table] = await ask(
        `SELECT count(*)||':'||md5(coalesce(string_agg(r::text,E'\\n' ORDER BY r::text),'')) FROM ledger."${table}" r`,
      );
    return { files: ledger.counts, rows };
  });
}
async function seed(home) {
  fs.mkdirSync(home, { mode: 0o700 });
  const config = native.generate();
  fs.writeFileSync(join(home, "keys.json"), JSON.stringify(config), {
    mode: 0o600,
  });
  const app = await native.start(root, home, {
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
  try {
    let cookie = "";
    const call = async (path, body) => {
      const form = body instanceof FormData;
      return fetch(app.origin + "/api" + path, {
        method: body ? "POST" : "GET",
        headers: {
          "X-Carbon": "1",
          "X-Desktop": app.token,
          cookie,
          ...(form ? {} : { "Content-Type": "application/json" }),
        },
        body: form ? body : JSON.stringify(body),
      });
    };
    const login = await call("/login", {
      name: "hse",
      password: config.HSE_PASS,
    });
    assert.equal(login.status, 200);
    cookie = login.headers.get("set-cookie").split(";")[0];
    const org = "/v1/orgs/" + (await (await call("/me")).json()).clients[0].id;
    const facility = (await (await call(org + "/facilities")).json())[0].id;
    const form = new FormData();
    form.append(
      "file",
      new Blob([fs.readFileSync("fixtures/generated/EVN01001.pdf")]),
      "test.pdf",
    );
    assert.equal(
      (await call(org + "/documents?facility=" + facility, form)).status,
      202,
    );
  } finally {
    await app.close();
  }
}

// Chờ tệp đánh dấu rồi giết cả nhóm tiến trình con, như khi mất điện.
async function kill(child, marker, find) {
  const ended = once(child, "exit");
  for (let i = 0; !fs.existsSync(marker); i++) {
    assert(i < 600 && child.exitCode === null, "slow step never started");
    await delay(100);
  }
  const home = typeof find === "function" ? find() : find;
  const running = home && join(home, "db/postmaster.pid");
  const server =
    running && fs.existsSync(running)
      ? Number(fs.readFileSync(running, "utf8").split("\n")[0])
      : 0;
  if (process.platform === "win32")
    execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
  else process.kill(-child.pid, "SIGKILL");
  await ended;
  // Chờ máy chủ cơ sở dữ liệu bị giết được hệ điều hành thu hồi rồi mới mở lại.
  for (let i = 0; server && alive(server); i++) {
    assert(i < 300, "database server survived the kill");
    await delay(100);
  }
}
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function asArchivePlatform(run) {
  return run();
}
function archiveRuntime() {
  return { root, extension: "clbackup", emulate: asArchivePlatform };
}

module.exports = {
  root,
  open,
  state,
  seed,
  kill,
  archiveRuntime,
  asArchivePlatform,
};
