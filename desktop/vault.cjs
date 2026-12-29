// Cold backups, encrypted by macOS. Only the app's own trusted images are supported.
const fs = require("node:fs");
const { join, dirname, sep } = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const exec = promisify(execFile);
const { randomUUID } = require("node:crypto");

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
  if (
    !["1", "2", "3"].includes(
      fs.readFileSync(join(home, "installed"), "utf8").trim(),
    ) ||
    fs.readFileSync(join(home, "db/PG_VERSION"), "utf8").trim() !== "16" ||
    fs.existsSync(join(home, "db/postmaster.pid")) ||
    !JSON.parse(fs.readFileSync(join(home, "keys.json"), "utf8")).STORE_KEY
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
  if (process.platform === "win32")
    return require("./archive.cjs").copy(root, home, target, password, false);
  const tmp = join(dirname(target), "." + randomUUID() + ".dmg");
  try {
    await disk(
      [
        "create",
        "-quiet",
        "-encryption",
        "AES-256",
        "-stdinpass",
        "-srcfolder",
        home,
        "-format",
        "UDZO",
        "-volname",
        "CarbonLedger Backup",
        tmp,
      ],
      password,
    );
    await disk(["verify", "-quiet", "-stdinpass", tmp], password);
    fs.chmodSync(tmp, 0o600);
    fs.renameSync(tmp, target);
  } finally {
    fs.rmSync(tmp, { force: true });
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
async function restore(home, image, password, root) {
  const folder = fs.mkdtempSync(join(dirname(home), "restore-"));
  const mount = join(folder, "source"),
    next = join(folder, "new");
  fs.mkdirSync(mount, { mode: 0o700 });
  fs.mkdirSync(next, { mode: 0o700 });
  let mounted = false;
  try {
    if (process.platform === "win32") {
      await require("./archive.cjs").copy(root, next, image, password, true);
      validate(next);
    } else {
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
    const id = String(Date.now());
    const old = home + "-before-" + id;
    const journal = home + ".restoring";
    fs.writeFileSync(journal, id, { flag: "wx", mode: 0o600, flush: true });
    fs.renameSync(home, old);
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
module.exports = { backup, restore, prompt, resume };
