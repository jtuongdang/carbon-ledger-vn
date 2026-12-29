// Bấm qua hộp thoại "Không thể mở sổ" trên chính main.cjs, với hộp thoại hệ điều hành và
// kho khóa được giả lập. Chỉ dùng hồ sơ tạm trong .native và bản chép của ứng dụng đã dựng.
const fs = require("node:fs");
const { dirname, join, resolve } = require("node:path");
const { createRequire } = require("node:module");
const { randomUUID } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const assert = require("node:assert/strict");
const { backup } = require("../desktop/vault.cjs");
const keys = require("../desktop/keys.cjs");
const { root, seed, state } = require("./ledger.cjs");
const { _electron } = createRequire(resolve("esg-console/package.json"))(
  "playwright",
);
const mac = process.platform === "darwin";
const source =
  process.env.QA_APP ||
  resolve(
    "desktop/release/CarbonLedger VN-darwin-arm64/CarbonLedger VN.app/Contents/MacOS/CarbonLedger VN",
  );

// Chạy trước main.cjs trong tiến trình Electron.
const stub = `
const fs = require("node:fs");
const { dialog } = require("electron");
const plan = JSON.parse(fs.readFileSync(process.env.QA_PLAN, "utf8"));
const log = (kind, text) =>
  fs.appendFileSync(process.env.QA_PLAN + ".log", JSON.stringify({ kind, text }) + "\\n");
dialog.showErrorBox = (_title, text) => log("error", text);
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [plan.image] });
dialog.showMessageBox = async (_win, options) => {
  const text = options.message + "\\n" + (options.detail || "");
  log("message", text);
  const answer = plan.answers.shift();
  if (!answer || !text.includes(answer.text)) {
    log("unexpected", text);
    return { response: options.cancelId ?? 0 };
  }
  return { response: options.buttons ? options.buttons.indexOf(answer.press) : 0 };
};
require("./vault.cjs").prompt = async () => plan.password;
const keys = require("./keys.cjs");
const real = keys.configure;
keys.configure = () =>
  real({
    isEncryptionAvailable: () => plan.keychain,
    encryptString: (value) => Buffer.from(value),
    decryptString: (value) => value.toString(),
  });
require("./main.cjs");
`;

function application(dir) {
  const bundle = mac ? resolve(dirname(source), "../..") : dirname(source);
  const copy = join(dir, mac ? "QA.app" : "app");
  fs.cpSync(bundle, copy, {
    recursive: true,
    verbatimSymlinks: true,
    mode: fs.constants.COPYFILE_FICLONE,
    filter: (path) => !/[\\/]resources[\\/]runtime$/i.test(path),
  });
  const resources = join(copy, mac ? "Contents/Resources" : "resources");
  fs.symlinkSync(root, join(resources, "runtime"), "junction");
  const code = join(resources, "app");
  for (const path of [code + ".asar", code])
    fs.rmSync(path, { recursive: true, force: true });
  fs.mkdirSync(code);
  for (const name of fs.readdirSync("desktop"))
    if (/\.(cjs|html|pub)$/.test(name))
      fs.copyFileSync(join("desktop", name), join(code, name));
  const info = JSON.parse(fs.readFileSync("desktop/package.json", "utf8"));
  fs.writeFileSync(
    join(code, "package.json"),
    JSON.stringify({ ...info, main: "qa.cjs" }),
  );
  fs.writeFileSync(join(code, "qa.cjs"), stub);
  return mac
    ? join(copy, "Contents/MacOS", source.split("/").at(-1))
    : join(copy, "CarbonLedger VN.exe");
}

async function test() {
  const dir = fs.mkdtempSync(resolve(".native/emergency-"));
  const pristine = join(dir, "pristine"),
    image = join(dir, "copy.clbackup"),
    password = randomUUID();
  await seed(pristine);
  const before = await state(pristine);
  delete before.rows.local_sessions;
  await backup(pristine, image, password, root);
  const executablePath = application(dir);
  // Cùng kho khóa giả với stub ở trên, để đọc lại sổ sau khi ứng dụng đóng.
  keys.configure({
    isEncryptionAvailable: () => true,
    decryptString: (value) => value.toString(),
  });

  async function run(name, { keychain, answers, prepare, check, quits }) {
    const profile = join(dir, name),
      home = join(profile, "ledger"),
      plan = join(dir, name + ".json");
    fs.mkdirSync(profile);
    if (prepare) {
      fs.cpSync(pristine, home, { recursive: true });
      fs.chmodSync(join(home, "db"), 0o700);
      prepare(home);
    }
    fs.writeFileSync(
      plan,
      JSON.stringify({ image, password, keychain, answers }),
    );
    const app = await _electron.launch({
      executablePath,
      args: ["--user-data-dir=" + profile, "--use-mock-keychain"],
      env: { ...process.env, QA_PLAN: plan },
      timeout: 30000,
    });
    let closed = false;
    app.on("close", () => (closed = true));
    const seen = () =>
      fs.existsSync(plan + ".log")
        ? fs
            .readFileSync(plan + ".log", "utf8")
            .trim()
            .split("\n")
            .map((line) => JSON.parse(line))
        : [];
    try {
      const page = quits ? null : await app.firstWindow();
      for (let i = 0; ; i++) {
        const events = seen();
        assert(
          !events.some((e) => e.kind === "unexpected"),
          name + ": " + JSON.stringify(events),
        );
        if (
          quits
            ? closed
            : events.length >= answers.length &&
              /^http:\/\/127\.0\.0\.1:\d+\/$/.test(page.url())
        )
          break;
        assert(i < 450, name + " timed out: " + JSON.stringify(events));
        await delay(200);
      }
    } finally {
      if (!closed) await app.close();
    }
    await check(home, seen(), profile);
    console.log("PASS", name.replaceAll("-", " "));
  }
  const restored = async (home, events) => {
    assert.deepEqual(
      events.filter((e) => e.kind === "error"),
      [],
    );
    const after = await state(home);
    // Mở ứng dụng luôn hủy các phiên đăng nhập cũ.
    delete after.rows.local_sessions;
    assert.deepEqual(after, before);
  };
  const open = { text: "Không thể mở sổ", press: "Phục hồi từ bản sao…" },
    locked = { text: "Không mở được khóa", press: "Phục hồi từ bản sao…" },
    confirm = { text: "Chỉ phục hồi bản sao tin cậy", press: "Phục hồi" },
    done = { text: "Đã phục hồi dữ liệu" };
  const seal = (home) => {
    const file = join(home, "keys.json");
    const value = Buffer.from(fs.readFileSync(file)).toString("base64");
    fs.writeFileSync(file, JSON.stringify({ sealed: value }));
  };

  const results = await Promise.allSettled([
    run("emergency-restore-despite-a-reused-PID", {
      keychain: true,
      answers: [open, confirm, done],
      prepare(home) {
        fs.writeFileSync(join(home, "installed"), "damaged");
        // Tiến trình của bài thử đang sống nhưng không phải máy chủ cơ sở dữ liệu.
        fs.writeFileSync(
          join(home, "db/postmaster.pid"),
          process.pid + "\n" + join(home, "db") + "\n",
        );
      },
      check: restored,
    }),
    run("refused-key-store-explains-itself-and-can-be-restored", {
      keychain: false,
      answers: [
        locked,
        confirm,
        { text: "Kho khóa hệ điều hành chưa sẵn sàng", press: "Phục hồi" },
        { text: "Khóa của sổ chưa được bảo vệ" },
      ],
      prepare: seal,
      check: restored,
    }),
    run("declining-unsealed-keys-keeps-the-ledger", {
      keychain: false,
      quits: true,
      answers: [
        locked,
        confirm,
        { text: "Kho khóa hệ điều hành chưa sẵn sàng", press: "Hủy" },
        { ...locked, press: "Thoát" },
      ],
      prepare(home) {
        seal(home);
        fs.writeFileSync(join(home, "marker"), "current");
      },
      check(home, events, profile) {
        assert.match(
          events.find((e) => e.kind === "error").text,
          /Sổ hiện tại được giữ nguyên/,
        );
        assert(fs.existsSync(join(home, "marker")));
        assert.deepEqual(
          fs.readdirSync(profile).filter((n) => /^(ledger.|restore-)/.test(n)),
          [],
        );
      },
    }),
  ]);
  const failed = results.filter((r) => r.status === "rejected");
  for (const { reason } of failed)
    console.error("FAIL", String(reason.message).slice(0, 600));
  if (failed.length) throw Error("Hồ sơ tạm giữ lại tại " + dir);
  fs.rmSync(dir, { recursive: true, force: true });
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
