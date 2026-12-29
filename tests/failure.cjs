// Sao lưu và phục hồi khi dữ liệu thiếu hoặc hỏng, và khi bị ngắt giữa chừng.
// Chỉ dùng sổ tạm trong .native. Trên Linux đi theo nhánh tệp .clbackup của Windows;
// nhánh .dmg cần chạy trên Mac.
const fs = require("node:fs");
const { join, resolve, dirname } = require("node:path");
const { randomUUID } = require("node:crypto");
const { spawn } = require("node:child_process");
const assert = require("node:assert/strict");
const schema = require("../desktop/schema.cjs");
const vault = require("../desktop/vault.cjs");
const {
  root,
  open,
  state,
  seed,
  kill,
  archiveRuntime,
  asArchivePlatform,
} = require("./ledger.cjs");

const failed = [];
let reset = () => {};
async function check(name, run) {
  try {
    reset();
    await run();
    console.log("PASS", name);
  } catch (e) {
    failed.push(name);
    console.log("FAIL", name, "::", String(e.message).split("\n")[0]);
  }
}
const leftovers = (folder) =>
  fs.readdirSync(folder).filter((n) => /^(backup|restore)-.{6}$/.test(n));

async function test() {
  fs.mkdirSync(".native", { recursive: true });
  const dir = fs.mkdtempSync(resolve(".native/failure-"));
  const profile = join(dir, "profile");
  fs.mkdirSync(profile);
  const home = join(profile, "ledger");
  await seed(home);
  const before = await state(home);
  const [table, index, exclusion] = await open(home, async (ask) => [
    await ask("SELECT pg_relation_filepath('ledger.facilities')"),
    await ask("SELECT pg_relation_filepath('ledger.facilities_pkey')"),
    // Chỉ mục GiST của ràng buộc chống trùng kỳ.
    await ask(
      "SELECT pg_relation_filepath(c.oid) FROM pg_class c JOIN pg_am a ON a.oid=c.relam JOIN pg_namespace n ON n.oid=c.relnamespace WHERE a.amname='gist' AND n.nspname='ledger' LIMIT 1",
    ),
  ]);
  assert(table && index && exclusion);
  const { root: runtime, extension, emulate } = archiveRuntime(dir);
  const password = randomUUID();
  const copy = (name) => join(dir, name + "." + extension);
  const good = copy("good");
  await emulate(() => vault.backup(home, good, password, runtime));
  // Mỗi ca bắt đầu lại từ cùng một sổ, để một ca trượt không kéo theo ca sau.
  const pristine = join(dir, "pristine");
  fs.cpSync(home, pristine, { recursive: true });
  reset = () => {
    fs.rmSync(profile, { recursive: true, force: true });
    fs.cpSync(pristine, home, { recursive: true });
    fs.chmodSync(join(home, "db"), 0o700);
    fs.writeFileSync(join(home, "marker"), "current");
  };
  const untouched = async () => {
    assert(fs.existsSync(join(home, "marker")), "current ledger was replaced");
    assert.deepEqual(await state(home), before);
    assert.deepEqual(leftovers(profile), []);
  };
  const refused = (image, secret = password) =>
    emulate(() =>
      assert.rejects(vault.restore(home, image, secret, runtime), (e) => {
        assert(!(e instanceof assert.AssertionError));
        return true;
      }),
    );

  // Bản sao tạo từ sổ đã thiếu tệp: phải bị từ chối, sổ đang dùng giữ nguyên.
  const damage = {
    "missing evidence file": (d) =>
      fs.rmSync(join(d, "files", fs.readdirSync(join(d, "files"))[0])),
    "missing evidence folder": (d) =>
      fs.rmSync(join(d, "files"), { recursive: true }),
    "truncated facility table": (d) => fs.truncateSync(join(d, "db", table), 0),
    "missing database table file": (d) => fs.rmSync(join(d, "db", table)),
    "missing database index file": (d) => fs.rmSync(join(d, "db", index)),
    "missing database GiST index file": (d) =>
      fs.rmSync(join(d, "db", exclusion)),
  };
  for (const [name, break_] of Object.entries(damage))
    await check("restore refuses a copy with a " + name, async () => {
      const work = join(dir, "damaged");
      fs.rmSync(work, { recursive: true, force: true });
      fs.cpSync(home, work, { recursive: true });
      fs.rmSync(join(work, "marker"));
      fs.chmodSync(join(work, "db"), 0o700);
      break_(work);
      const image = copy(name.replaceAll(" ", "-"));
      // Đóng gói trực tiếp để mô phỏng tệp được tạo mà không qua bước kiểm tra.
      await emulate(() =>
        require("../desktop/archive.cjs").copy(
          runtime,
          work,
          image,
          password,
          false,
        ),
      );

      await refused(image);
      await untouched();
    });
  for (const name of ["keys.json", "installed", "db/PG_VERSION"])
    await check("backup refuses a ledger without " + name, async () => {
      fs.rmSync(join(home, name));
      const image = copy("without");
      await emulate(() =>
        assert.rejects(vault.backup(home, image, password, runtime)),
      );
      assert(!fs.existsSync(image));
      assert.deepEqual(leftovers(profile), []);
    });
  for (const [name, change] of Object.entries({
    "one byte changed": (b) => ((b[b.length >> 1] ^= 1), b),
    "the end cut off": (b) => b.subarray(0, b.length - 100),
  }))
    await check("restore refuses a copy with " + name, async () => {
      const image = copy(name.replaceAll(" ", "-"));
      fs.writeFileSync(image, change(fs.readFileSync(good)));
      await refused(image);
      await untouched();
    });
  await check("restore refuses a wrong password", async () => {
    await refused(good, randomUUID());
    await untouched();
  });

  // Ngắt giữa chừng: giết cả nhóm tiến trình khi đang sao lưu hoặc đang phục hồi.
  const interrupted = async (mode, args, marker, find) => {
    const child = spawn(process.execPath, [__filename, mode, ...args], {
      stdio: "ignore",
      detached: true,
      env: { ...process.env, QA_RUNTIME: root },
    });
    await kill(child, marker, find);
  };
  await check("interrupted backup leaves no copy behind", async () => {
    const marker = join(dir, "packed");
    const image = copy("interrupted");
    await interrupted(
      "backup",
      [home, image, password, runtime, marker],
      marker,
    );
    assert(!fs.existsSync(image), "partial backup under the chosen name");
    assert.deepEqual(await state(home), before);
    console.log("     temporary folders after the kill:", leftovers(profile));
    vault.sweep(home);
    assert.deepEqual(leftovers(profile), [], "unencrypted copy left on disk");
  });
  await check("interrupted restore keeps the ledger", async () => {
    const marker = join(dir, "checking");
    const step = join(dir, "slow.sql");
    fs.writeFileSync(
      step,
      "\\o '" +
        marker.replaceAll("\\", "/") +
        "'\nSELECT 'started';\n\\o\nSELECT pg_sleep(120);\n",
    );
    const candidate = () => {
      const [folder] = leftovers(profile);
      return folder && join(profile, folder, "new");
    };
    await interrupted(
      "restore",
      [home, good, password, runtime, step],
      marker,
      candidate,
    );
    assert(fs.existsSync(join(home, "marker")), "current ledger was replaced");
    assert.deepEqual(await state(home), before);
    console.log("     temporary folders after the kill:", leftovers(profile));
    vault.sweep(home);
    assert.deepEqual(leftovers(profile), [], "unencrypted copy left on disk");
  });
  await check("a good copy still restores", async () => {
    const old = await emulate(() =>
      vault.restore(home, good, password, runtime),
    );
    assert(fs.existsSync(join(old, "marker")));
    assert.deepEqual(await state(home), before);
    vault.sweep(home);
    assert(fs.existsSync(old) && fs.existsSync(home));
  });
  if (failed.length) {
    console.log("Sổ tạm giữ lại tại", dir);
    process.exitCode = 1;
  } else fs.rmSync(dir, { recursive: true, force: true });
}

const [mode, ...args] = process.argv.slice(2);
if (mode === "backup" || mode === "restore") {
  const [home, image, password, runtime, step] = args;
  if (mode === "backup") {
    // Pause after the real worker packed the private ZIP, before encryption.
    const createReadStream = fs.createReadStream;
    fs.createReadStream = (file, ...args) => {
      if (String(file).endsWith("contents.zip")) {
        fs.writeFileSync(step, "started");
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 120000);
      }
      return createReadStream(file, ...args);
    };
  } else if (step)
    schema.migrations.push({ version: schema.latest() + 1, file: step });
  asArchivePlatform(() => vault[mode](home, image, password, runtime)).catch(
    () => (process.exitCode = 1),
  );
} else
  test().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
