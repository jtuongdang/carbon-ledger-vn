const fs = require("node:fs"),
  { join, dirname } = require("node:path");
const crypto = require("node:crypto"),
  { promisify } = require("node:util");
const { pipeline } = require("node:stream/promises");
const run = promisify(require("node:child_process").execFile);
const scrypt = promisify(crypto.scrypt);
const magic = Buffer.from("CLVNZIP1");
function key(password, salt) {
  return scrypt(password, salt, 32, {
    N: 131072,
    r: 8,
    p: 1,
    maxmem: 256 * 1024 * 1024,
  });
}
async function processZip(root, mode, home, path) {
  const bin = root ? join(root, "jobs/python.exe") : "python3";
  const script = root ? join(root, "jobs/archive.py") : "standalone/archive.py";
  const mac = root && process.platform === "darwin";
  const program = mac ? join(root, "jobs/jobs") : bin;
  const args = mac
    ? [mode, home, path]
    : ["-I", "-B", script, mode, home, path];
  const keys = require("./keys.cjs");
  const file = join(home, "keys.json");
  const portable =
    mode === "pack" && keys.protectedFile(file)
      ? JSON.stringify(keys.read(file))
      : "";
  const task = run(program, args, {
    windowsHide: true,
    timeout: 1800000,
  });
  task.child.stdin.on("error", () => {});
  task.child.stdin.end(portable);
  await task;
}
async function decrypt(src, out, password) {
  const fd = await fs.promises.open(src, "r");
  try {
    const size = (await fd.stat()).size;
    const header = Buffer.alloc(36),
      tag = Buffer.alloc(16);
    await fd.read(header, 0, 36, 0);
    if (size < 53 || !header.subarray(0, 8).equals(magic)) throw Error();
    await fd.read(tag, 0, 16, size - 16);
    const dec = crypto.createDecipheriv(
      "aes-256-gcm",
      await key(password, header.subarray(8, 24)),
      header.subarray(24),
    );
    dec.setAAD(header);
    dec.setAuthTag(tag);
    await pipeline(
      fd.createReadStream({ start: 36, end: size - 17, autoClose: false }),
      dec,
      fs.createWriteStream(out, { flags: "wx", mode: 0o600 }),
    );
  } catch {
    throw Error("Bản sao bị hỏng hoặc mật khẩu không đúng.");
  } finally {
    await fd.close();
  }
}
async function copy(root, home, path, password, restore) {
  const work = fs.mkdtempSync(join(dirname(home), "backup-"));
  const zip = join(work, "contents.zip");
  const tmp = path + "." + crypto.randomUUID() + ".tmp";
  try {
    if (restore) {
      await decrypt(path, zip, password);
      await processZip(root, "unpack", home, zip);
    } else {
      await processZip(root, "pack", home, zip);
      const salt = crypto.randomBytes(16),
        iv = crypto.randomBytes(12);
      const header = Buffer.concat([magic, salt, iv]);
      const enc = crypto.createCipheriv(
        "aes-256-gcm",
        await key(password, salt),
        iv,
      );
      enc.setAAD(header);
      fs.writeFileSync(tmp, header, { flag: "wx", mode: 0o600 });
      await pipeline(
        fs.createReadStream(zip),
        enc,
        fs.createWriteStream(tmp, { flags: "a" }),
      );
      fs.appendFileSync(tmp, enc.getAuthTag());
      fs.unlinkSync(zip);
      await decrypt(tmp, zip, password);
      await processZip(root, "verify", home, zip);
      if (fs.existsSync(path)) throw Error("Tệp đã tồn tại.");
      fs.renameSync(tmp, path);
    }
  } finally {
    if (!restore) fs.rmSync(tmp, { force: true });
    fs.rmSync(work, { recursive: true, force: true });
  }
}
async function prompt(message) {
  const cmd = String.raw`
 Add-Type -AssemblyName System.Windows.Forms
 $form=New-Object Windows.Forms.Form
 $form.Text='CarbonLedger VN'
 $form.StartPosition='CenterScreen'
 $form.ClientSize=New-Object Drawing.Size(460,132)
 $label=New-Object Windows.Forms.Label
 $label.SetBounds(16,12,430,25)
 $label.Text=$env:CL_PROMPT
 $pass=New-Object Windows.Forms.TextBox
 $pass.UseSystemPasswordChar=$true
 $pass.SetBounds(16,40,428,26)
 $ok=New-Object Windows.Forms.Button
 $ok.SetBounds(340,85,104,32)
 $ok.Text='OK'
 $ok.DialogResult='OK'
 $form.AcceptButton=$ok
 $form.Controls.AddRange(@($label,$pass,$ok))
 if($form.ShowDialog() -eq 'OK'){[Console]::Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($pass.Text)))}
`;
  const r = await run(
    join(
      process.env.SystemRoot,
      "System32/WindowsPowerShell/v1.0/powershell.exe",
    ),
    ["-NoProfile", "-NonInteractive", "-STA", "-Command", cmd],
    { windowsHide: true, env: { ...process.env, CL_PROMPT: message } },
  );
  return r.stdout
    ? Buffer.from(r.stdout, "base64").toString("utf8")
    : undefined;
}
module.exports = { copy, prompt };
