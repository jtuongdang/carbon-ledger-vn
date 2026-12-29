const fs = require("node:fs");
const { join, dirname } = require("node:path");
const { randomBytes, createHash, createDecipheriv } = require("node:crypto");
const { spawn, execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { createInterface } = require("node:readline");
const { once } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");
const keyStore = require("./keys.cjs");
const schema = require("./schema.cjs");
const execute = promisify(execFile);
const windows = process.platform === "win32";
async function loopbackPort() {
  const s = require("node:net").createServer();
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  const port = String(s.address().port);
  await new Promise((resolve) => s.close(resolve));
  return port;
}
const secret = () => randomBytes(32).toString("hex");
const fields =
  "DB_ADMIN DB_PASS STORE_KEY PACK_KEY MFA_KEY HSE_PASS AUDITOR_PASS EDITOR_PASS CONSULTANT_PASS".split(
    " ",
  );
function generate() {
  return Object.fromEntries(fields.map((k) => [k, secret()]));
}
async function start(root, home, options = {}) {
  const vault = require("./vault.cjs");
  vault.resume(home);
  if (!fs.existsSync(home) && !options.provision) {
    fs.mkdirSync(dirname(home), { recursive: true, mode: 0o700 });
    // Only promote a fully initialized, stopped database to the live profile.
    const stage = fs.mkdtempSync(home + "-new-");
    try {
      const initialized = await openRuntime(root, stage, { checkOnly: true });
      await initialized.close();
      fs.renameSync(stage, home);
    } catch (error) {
      if (!fs.existsSync(join(stage, "db/postmaster.pid")))
        fs.rmSync(stage, { recursive: true, force: true });
      throw error;
    }
  }
  return openRuntime(root, home, options);
}
// Every table and sequence is read in full; an index with no pages has lost its file.
const databaseCheck = `DO $$
DECLARE item record; broken boolean;
BEGIN
  SET LOCAL enable_indexscan = off;
  SET LOCAL enable_indexonlyscan = off;
  SET LOCAL enable_bitmapscan = off;
  -- A truncated heap can look like a valid empty table. Recheck composite
  -- references on the heap itself, including nullable MATCH SIMPLE keys.
  FOR item IN
    SELECT k.conrelid::regclass AS child, k.confrelid::regclass AS parent,
      string_agg(format('a.%I IS NOT NULL', a.attname),' AND ') AS present,
      string_agg(format('a.%I = b.%I', a.attname,b.attname),' AND ') AS matches
    FROM pg_constraint k
    CROSS JOIN LATERAL unnest(k.conkey,k.confkey) AS cols(src,dst)
    JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=cols.src
    JOIN pg_attribute b ON b.attrelid=k.confrelid AND b.attnum=cols.dst
    WHERE k.contype='f' AND k.connamespace='ledger'::regnamespace
    GROUP BY k.oid,k.conrelid,k.confrelid
  LOOP
    EXECUTE format('SELECT EXISTS (SELECT FROM %s a WHERE %s AND NOT EXISTS (SELECT FROM %s b WHERE %s))',
      item.child,item.present,item.parent,item.matches) INTO broken;
    IF broken THEN RAISE EXCEPTION 'Invalid reference from % to %',item.child,item.parent; END IF;
  END LOOP;
  IF NOT EXISTS (SELECT FROM ledger.local_users WHERE login='hse' AND (NOT disabled OR password_hash IS NULL))
     THEN RAISE EXCEPTION 'Missing manager'; END IF;
  FOR item IN SELECT c.oid::regclass AS name FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'm', 'S') AND c.relpersistence <> 't'
      AND n.nspname NOT IN ('pg_catalog', 'information_schema')
  LOOP
    EXECUTE 'SELECT count(r::text) FROM ONLY ' || item.name || ' r';
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relkind = 'i'
    AND c.relpersistence <> 't' AND pg_relation_size(c.oid) = 0)
  THEN
    RAISE EXCEPTION 'An index file is missing';
  END IF;
END $$`;
async function openRuntime(
  root,
  home,
  { provision, checkOnly = false, onFailure = () => {} } = {},
) {
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  fs.chmodSync(home, 0o700);
  const data = join(home, "db"),
    keys = join(home, "keys.json"),
    log = join(home, "desktop.log");
  if (fs.existsSync(log) && fs.statSync(log).size > 2000000)
    fs.renameSync(log, log + ".old");
  const record = (line) =>
    fs.appendFileSync(log, new Date().toISOString() + " " + line + "\n", {
      mode: 0o600,
    });
  const fresh = !fs.existsSync(data);
  if (
    fresh &&
    (fs.existsSync(join(home, "installed")) ||
      fs.existsSync(join(home, "files")))
  )
    throw Error("Missing database");
  // Refuse a ledger from a newer build before anything in it is started or changed.
  if (!fresh && fs.existsSync(join(home, "installed"))) schema.read(home);
  if (!fs.existsSync(keys) && fresh && !fs.existsSync(join(home, "files")))
    fs.writeFileSync(keys, JSON.stringify(generate()), {
      mode: 0o600,
      flag: "wx",
    });
  const config = keyStore.read(keys);
  if (
    fields.slice(0, 5).some((k) => typeof config[k] !== "string" || !config[k])
  )
    throw Error("Missing keys");
  const { DB_ADMIN, PACK_KEY } = config;
  const appKeys = Object.fromEntries(
    fields
      .slice(1)
      .filter((key) => key !== "PACK_KEY" && config[key])
      .map((key) => [key, config[key]]),
  );
  const scratch = fs.mkdtempSync(
    join(windows ? require("node:os").tmpdir() : "/tmp", "clvn-"),
  );
  fs.chmodSync(scratch, 0o700);
  const PGHOST = windows ? "127.0.0.1" : scratch;
  const PGPORT = windows ? await loopbackPort() : "5432";
  const env = {
    PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
    HOME: home,
    LANG: "en_US.UTF-8",
    TMPDIR: scratch,
    ...(windows
      ? {
          PATH:
            join(process.env.SystemRoot, "System32") +
            ";" +
            process.env.SystemRoot,
          SystemRoot: process.env.SystemRoot,
          COMSPEC: process.env.COMSPEC,
          USERPROFILE: process.env.USERPROFILE,
          APPDATA: process.env.APPDATA,
          LOCALAPPDATA: process.env.LOCALAPPDATA,
          TEMP: scratch,
          TMP: scratch,
          PGCLIENTENCODING: "UTF8",
          LANG: "C",
        }
      : {}),
  };
  const pg = (bin) => join(root, "pg/bin", bin + (windows ? ".exe" : ""));
  const opts = {
    cwd: home,
    windowsHide: true,
    env: {
      ...env,
      PGHOST,
      PGPORT,
      PGUSER: "postgres",
      PGPASSWORD: DB_ADMIN,
      DB_PASS: config.DB_PASS,
    },
    timeout: 120000,
  };
  const run = (bin, ...args) => execute(pg(bin), args, opts);
  const sql = (...args) =>
    run("psql", "-X", "-v", "ON_ERROR_STOP=1", "-d", "carbon", ...args);
  let postgres,
    api,
    worker,
    watch,
    stopping = false,
    closed,
    origin;
  function child(file, args, variables, ready) {
    const p = spawn(file, args, {
      cwd: home,
      windowsHide: true,
      env: variables,
      stdio: ["pipe", "pipe", "pipe"],
    });
    p.stdin.on("error", () => {});
    p.on("error", (err) => record(err.message));
    createInterface({ input: p.stdout }).on("line", (s) => {
      if (s.startsWith("CARBON_READY ")) ready?.(s.slice(13).trim());
      else record(s);
    });
    createInterface({ input: p.stderr }).on("line", record);
    return p;
  }
  const alive = (p) =>
    p && p.exitCode === null && p.signalCode === null && p.pid;
  async function stop(p, signal, timeout) {
    if (!alive(p)) return;
    const ended = once(p, "exit").catch(() => {});
    if (signal) p.kill(signal);
    else p.stdin.end();
    let timer;
    await Promise.race([
      ended,
      new Promise((resolve) => {
        timer = setTimeout(resolve, timeout);
      }),
    ]);
    clearTimeout(timer);
    if (alive(p)) {
      p.kill("SIGKILL");
      await ended;
    }
  }
  function close() {
    stopping = true;
    return (closed ??= (async () => {
      await stop(worker, "SIGTERM", 4000);
      await stop(api, null, 8000);
      if (windows && alive(postgres)) {
        try {
          await run("pg_ctl", "-D", data, "-m", "fast", "-w", "stop");
        } catch (e) {
          if (alive(postgres)) record("pg_ctl: " + e.message);
        }
      } else if (!windows) await stop(postgres, "SIGINT", 30000);
      watch?.stdin.end();
      fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 4 });
    })());
  }
  try {
    if (fresh) {
      const pass = join(scratch, "init");
      fs.writeFileSync(pass, DB_ADMIN + "\n", { mode: 0o600 });
      const dir = fs.mkdtempSync(join(home, "init-"));
      try {
        await run(
          "initdb",
          "-D",
          dir,
          "-U",
          "postgres",
          "-A",
          "scram-sha-256",
          "--pwfile=" + pass,
          "--data-checksums",
          "--locale=C",
          "-E",
          "UTF8",
        );
        fs.renameSync(dir, data);
      } finally {
        fs.rmSync(pass, { force: true });
      }
    }
    postgres = child(
      pg("postgres"),
      [
        "-D",
        data,
        ...(windows
          ? ["-h", PGHOST, "-p", PGPORT]
          : [
              "-k",
              PGHOST,
              "-c",
              "listen_addresses=",
              "-c",
              "unix_socket_permissions=0700",
            ]),
        "-c",
        "shared_buffers=128MB",
        "-c",
        "work_mem=16MB",
        "-c",
        "log_min_error_statement=panic",
      ],
      env,
    );
    // Close this exact postmaster even if Electron exits unexpectedly.
    if (windows) {
      watch = child(
        process.execPath,
        [
          "-e",
          `
        const fs=require("node:fs"),[dir,pid,ctl]=process.argv.slice(1);
        process.stdin.resume().once("end",()=>{
          try{
            if(fs.readFileSync(dir+"/postmaster.pid","utf8").split(/\\s+/)[0]===pid)
              require("node:child_process").execFileSync(ctl,["-D",dir,"-m","fast","stop"],{windowsHide:true});
          }catch{}
        });
      `,
          data,
          String(postgres.pid),
          pg("pg_ctl"),
        ],
        { ...env, ELECTRON_RUN_AS_NODE: "1" },
      );
    } else
      watch = child(
        "/bin/sh",
        [
          "-c",
          'read -r line; if [ "$(head -1 "$1/postmaster.pid" 2>/dev/null)" = "$2" ]; then kill -INT "$2"; fi',
          "guard",
          data,
          String(postgres.pid),
        ],
        env,
      );
    for (let i = 0; ; i++) {
      try {
        await run("psql", "-X", "-d", "postgres", "-c", "select 1");
        break;
      } catch (e) {
        if (!alive(postgres) || i >= 200) throw e;
        await delay(100);
      }
    }
    if (fresh) {
      await run("createdb", "carbon");
      if (provision) await provision({ sql, run, config });
      else {
        for (const filename of [
          "phase-0-schema.sql",
          "base.sql",
          "upgrade.sql",
        ])
          await sql("-f", join(root, "sql", filename));
        await sql("-c", "UPDATE ledger.local_users SET disabled=true");
      }
      await sql(
        "-c",
        "GRANT UPDATE(disabled) ON ledger.local_users TO ledger_api",
      );
      fs.writeFileSync(join(home, "installed"), "1\n", {
        flag: "wx",
        mode: 0o600,
      });
    }
    if (!fs.existsSync(join(home, "installed")))
      throw Error("Incomplete installation");
    // A schema change on a large ledger may outlast the normal two-minute limit.
    await schema.upgrade(home, root, (...args) =>
      execute(
        pg("psql"),
        ["-X", "-v", "ON_ERROR_STOP=1", "-d", "carbon", ...args],
        { ...opts, timeout: 1800000 },
      ),
    );
    // Reading every value of every table finds a missing or damaged database file
    // before a ledger is backed up or swapped in for the current one.
    const readDatabase = async () => {
      try {
        await execute(
          pg("psql"),
          ["-X", "-v", "ON_ERROR_STOP=1", "-d", "carbon", "-c", databaseCheck],
          { ...opts, timeout: 1800000 },
        );
      } catch (e) {
        record("Database check failed " + (e.stderr || e.message));
        throw Error(
          "Cơ sở dữ liệu bị thiếu hoặc hỏng. Giữ nguyên dữ liệu và kiểm tra bản sao lưu.",
        );
      }
    };
    const inspect = async () => {
      await readDatabase();
      const counts = { documents: 0, reports: 0 };
      for (const [name, table] of [
        ["documents", "evidence_documents"],
        ["reports", "report_exports"],
      ]) {
        let offset = 0;
        while (true) {
          const rows = (
            await sql(
              "-Atc",
              "select json_build_array(object_key,version_id,encode(sha256,'hex')) from ledger." +
                table +
                " order by org_id,id limit 200 offset " +
                offset,
            )
          ).stdout.trim();
          if (!rows) break;
          for (const line of rows.split("\n")) {
            const [key, version, hash] = JSON.parse(line);
            const address = createHash("sha256")
              .update(key + "\n" + version)
              .digest();
            try {
              const file = join(home, "files", address.toString("hex"));
              const stat = await fs.promises.lstat(file);
              if (!stat.isFile() || stat.size < 28) throw Error();
              const input = await fs.promises.readFile(file);
              const aes = createDecipheriv(
                "aes-256-gcm",
                Buffer.from(config.STORE_KEY, "hex"),
                input.subarray(0, 12),
              );
              aes.setAAD(address);
              aes.setAuthTag(input.subarray(12, 28));
              const actual = createHash("sha256")
                .update(aes.update(input.subarray(28)))
                .update(aes.final())
                .digest("hex");
              if (actual !== hash) throw Error();
            } catch {
              throw Error(
                "Tệp bị thiếu hoặc hỏng. Mã đối chiếu " +
                  hash.slice(0, 16) +
                  ". Giữ nguyên dữ liệu và kiểm tra bản sao lưu.",
              );
            }
            counts[name]++;
            offset++;
          }
          if (offset % 200) break;
        }
      }
      return counts;
    };
    if (checkOnly) {
      const counts = await inspect();
      return { close, counts, sql };
    }
    const DESKTOP_TOKEN = secret(),
      WORKER_KEY = secret();
    origin = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("API timeout")), 45000);
      api = child(
        join(root, windows ? "api/Carbon.exe" : "api/Carbon"),
        [],
        {
          ...env,
          ...appKeys,
          PGHOST,
          PGPORT,
          CARBON_HOME: home,
          DESKTOP_TOKEN,
          WORKER_KEY,
          DOTNET_ENVIRONMENT: "Production",
          Logging__LogLevel__Default: "Warning",
        },
        (url) => {
          clearTimeout(timer);
          resolve(url);
        },
      );
      api.once("close", () => {
        clearTimeout(timer);
        reject(Error("API startup failed"));
      });
    });
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))
      throw Error("Invalid endpoint");
    if (config.HSE_PASS) {
      for (const field of fields.slice(5)) delete config[field];
      keyStore.write(keys, config, keyStore.protectedFile(keys));
    }
    function launch(attempt = 0) {
      worker = child(
        join(root, windows ? "jobs/python.exe" : "jobs/jobs"),
        windows ? ["-B", "-X", "utf8", join(root, "jobs/jobs.py")] : [],
        {
          ...env,
          API_URL: origin,
          PACK_KEY,
          WORKER_KEY,
          READ_TOOL: join(root, "Read"),
          OWNER: String(process.pid),
        },
      );
      worker.once("close", () => {
        if (stopping) return;
        if (attempt >= 3) return onFailure();
        setTimeout(() => {
          if (!stopping) launch(attempt + 1);
        }, 1000);
      });
    }
    launch();
    for (const service of [api, postgres])
      service.once("exit", () => {
        if (!stopping) onFailure();
      });
    return { origin, token: DESKTOP_TOKEN, close, sql, run, inspect };
  } catch (e) {
    record("Startup failed " + (e.code || "") + " " + (e.stderr || e.message));
    await close();
    throw e;
  }
}
module.exports = { start, generate };
