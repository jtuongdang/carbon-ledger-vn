// Authenticated cold backups. Read legacy disk images only on macOS.
const fs = require("node:fs");
const { join, dirname, sep } = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const exec = promisify(execFile);
const keys = require("./keys.cjs");

function disk(args, password) {
  return new Promise((ok, fail) => {
    const child = execFile(
      "/usr/bin/hdiutil",
      args,
      { timeout: 1800000 },
      (error) =>
        error
          ? fail(
              Error(
                "Không thể xử lý bản sao. Kiểm tra mật khẩu, dung lượng đĩa và tệp đã chọn.",
              ),
            )
          : ok(),
    );
    child.stdin.on("error", () => {});
    child.stdin.end(password + "\0");
  });
}
function validate(home) {
  try {
    require("./schema.cjs").read(home);
  } catch (error) {
    if (error.code !== "NEWER_LEDGER") throw error;
    throw Error(
      "Bản sao được tạo bởi bản CarbonLedger VN mới hơn. Cài bản mới rồi phục hồi.",
    );
  }
  if (
    fs.readFileSync(join(home, "db/PG_VERSION"), "utf8").trim() !== "16" ||
    fs.existsSync(join(home, "db/postmaster.pid")) ||
    !keys.read(join(home, "keys.json")).STORE_KEY
  )
    throw Error("Bản sao không tương thích hoặc dữ liệu đang sử dụng.");
}
async function backup(home, target, password, root) {
  validate(home);
  if (
    password.length < 15 ||
    target.startsWith(home + sep) ||
    fs.existsSync(target)
  )
    throw Error("Chọn tên tệp mới ngoài thư mục dữ liệu.");
  await require("./archive.cjs").copy(root, home, target, password, false);
}
// Unreadable keys count as sealed, so the user is asked instead of losing protection.
function wasSealed(home) {
  const file = join(home, "keys.json");
  if (!fs.existsSync(file)) return false;
  try {
    return keys.protectedFile(file);
  } catch {
    return true;
  }
}
function resume(home) {
  const journal = home + ".restoring";
  if (!fs.existsSync(journal)) return;
  const id = fs.readFileSync(journal, "utf8");
  if (!/^\d{13}$/.test(id)) throw Error("Invalid restore marker");
  const old = home + "-before-" + id;
  if (!fs.existsSync(home)) {
    if (!fs.existsSync(old)) throw Error("Missing previous ledger");
    fs.renameSync(old, home);
  }
  fs.unlinkSync(journal);
}
// A backup or restore that was killed leaves temporary folders holding a full,
// unencrypted copy of the ledger. Call only while neither of them is running.
function sweep(home) {
  const temporary = /^(backup|restore)-[A-Za-z0-9]{6}$/;
  for (const name of fs.readdirSync(dirname(home))) {
    const folder = join(dirname(home), name);
    if (!temporary.test(name) || !fs.lstatSync(folder).isDirectory()) continue;
    for (const item of fs.readdirSync(folder))
      if (item === "new" || item === "contents.zip" || temporary.test(item))
        fs.rmSync(join(folder, item), { recursive: true, force: true });
    const mount = join(folder, "source");
    if (
      process.platform === "darwin" &&
      name.startsWith("restore-") &&
      fs.existsSync(mount) &&
      fs.lstatSync(mount).isDirectory() &&
      fs.statSync(mount).dev !== fs.statSync(folder).dev
    ) {
      // Never recurse into a mounted volume. Only detach an image at this exact mount point.
      const { execFileSync } = require("node:child_process");
      const run = (file, args, input) =>
        execFileSync(file, args, { input, timeout: 20000 });
      const info = run("/usr/bin/hdiutil", ["info", "-plist"]);
      const images = JSON.parse(
        run("/usr/bin/plutil", ["-convert", "json", "-o", "-", "-"], info),
      ).images;
      const ours = images.some((image) =>
        image["system-entities"]?.some(
          (entity) =>
            entity["mount-point"] &&
            entity["mount-point"] === fs.realpathSync(mount),
        ),
      );
      if (!ours) throw Error("Không xác nhận được ảnh đĩa phục hồi đang gắn.");
      run("/usr/bin/hdiutil", ["detach", mount]);
    }
    for (const path of [join(folder, "source"), folder])
      try {
        fs.rmdirSync(path);
      } catch {}
  }
}
// True only while the postmaster named in postmaster.pid still serves this ledger.
// A crash leaves the file behind, and the system may give its PID to another program.
async function inUse(home) {
  const data = join(home, "db");
  let pid;
  try {
    pid = Number(
      fs.readFileSync(join(data, "postmaster.pid"), "utf8").split("\n")[0],
    );
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  // Accented letters may be printed differently, so any postgres counts then.
  const plain = /^[\x20-\x7e]+$/.test(data);
  try {
    process.kill(pid, 0);
  } catch (error) {
    if (error.code === "ESRCH") return false;
  }
  try {
    if (process.platform === "win32") {
      const { stdout } = await exec(
        join(
          process.env.SystemRoot,
          "System32/WindowsPowerShell/v1.0/powershell.exe",
        ),
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "$p=Get-CimInstance Win32_Process -Filter 'ProcessId=" +
            pid +
            "' -ErrorAction Stop; if($p){@{name=$p.Name;line=$p.CommandLine}|ConvertTo-Json -Compress}",
        ],
        { windowsHide: true, timeout: 30000 },
      );
      if (!stdout.trim()) return false;
      const { name, line } = JSON.parse(stdout);
      return (
        name.toLowerCase() === "postgres.exe" &&
        (!line || !plain || line.toLowerCase().includes(data.toLowerCase()))
      );
    }
    const { stdout } = await exec(
      "/bin/ps",
      ["-ww", "-p", String(pid), "-o", "args="],
      { timeout: 30000, env: { LC_ALL: "en_US.UTF-8" } },
    );
    return stdout.includes("postgres -D " + (plain ? data + " " : ""));
  } catch (error) {
    // ps exits with 1 and prints nothing when the process has just ended.
    if (error.code === 1 && !error.stdout?.trim() && !error.stderr?.trim())
      return false;
    return true;
  }
}
// `allowUnsealed` asks the user before a ledger whose keys were bound to the
// operating system is replaced by one whose keys are only protected by file access.
async function restore(home, image, password, root, allowUnsealed) {
  const folder = fs.mkdtempSync(join(dirname(home), "restore-"));
  const mount = join(folder, "source"),
    next = join(folder, "new");
  fs.mkdirSync(mount, { mode: 0o700 });
  fs.mkdirSync(next, { mode: 0o700 });
  let mounted = false;
  try {
    const fd = fs.openSync(image, "r");
    const signature = Buffer.alloc(8);
    try {
      fs.readSync(fd, signature);
    } finally {
      fs.closeSync(fd);
    }
    if (
      process.platform !== "darwin" ||
      signature.toString() === "CLVNZIP1" ||
      !image.toLowerCase().endsWith(".dmg")
    ) {
      await require("./archive.cjs").copy(root, next, image, password, true);
      if (process.platform !== "win32") {
        fs.chmodSync(join(next, "db"), 0o700);
        fs.chmodSync(join(next, "keys.json"), 0o600);
      }
      validate(next);
    } else {
      await disk(["verify", "-quiet", "-stdinpass", image], password);
      await disk(
        [
          "attach",
          "-readonly",
          "-nobrowse",
          "-noautoopen",
          "-mountpoint",
          mount,
          "-stdinpass",
          image,
        ],
        password,
      );
      mounted = true;
      for (const name of ["db", "files", "keys.json", "installed"]) {
        const path = join(mount, name);
        if (name === "files" && !fs.existsSync(path)) continue;
        fs.cpSync(path, join(next, name), {
          recursive: true,
          filter: (p) => {
            const st = fs.lstatSync(p);
            if (!st.isDirectory() && !st.isFile())
              throw Error("Bản sao chứa tệp không được hỗ trợ.");
            return true;
          },
        });
      }
      fs.chmodSync(join(next, "db"), 0o700);
      fs.chmodSync(join(next, "keys.json"), 0o600);
      validate(next);
      await disk(["detach", mount], "");
      mounted = false;
    }
    if (!root) throw Error("Missing runtime");
    const candidate = await require("./native.cjs").start(root, next, {
      checkOnly: true,
    });
    await candidate.close();
    let sealed = false;
    try {
      keys.protect(next);
      sealed = true;
    } catch {}
    if (!sealed && wasSealed(home) && !(await allowUnsealed?.()))
      throw Error("Kho khóa chưa sẵn sàng. Sổ hiện tại được giữ nguyên.");
    // A computer whose first setup failed has no ledger to keep.
    if (!fs.existsSync(home)) {
      fs.renameSync(next, home);
      return null;
    }
    const id = String(Date.now());
    const old = home + "-before-" + id;
    const journal = home + ".restoring";
    fs.writeFileSync(journal, id, { flag: "wx", mode: 0o600, flush: true });
    try {
      fs.renameSync(home, old);
    } catch (error) {
      fs.unlinkSync(journal);
      throw error;
    }
    try {
      fs.renameSync(next, home);
    } catch (error) {
      fs.renameSync(old, home);
      throw error;
    }
    fs.unlinkSync(journal);
    return old;
  } finally {
    if (mounted) await disk(["detach", mount], "");
    fs.rmSync(folder, { recursive: true, force: true });
  }
}
async function prompt(message) {
  if (process.platform === "win32")
    return require("./archive.cjs").prompt(message);
  const result = await exec("/usr/bin/osascript", [
    "-e",
    'text returned of (display dialog "' +
      message +
      '" default answer "" with hidden answer with title "CarbonLedger VN" buttons {"Hủy", "Tiếp tục"} default button 2 cancel button 1)',
  ]).catch(() => null);
  return result?.stdout.replace(/\n$/, "");
}
module.exports = { backup, restore, prompt, resume, sweep, inUse };
