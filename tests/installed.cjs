// Run with Node 24 and esg-console dev dependencies on the installed target.
// The test uses an isolated user-data-dir and never opens the live ledger.
const { execFileSync } = require("node:child_process");
const { join, resolve } = require("node:path");
const { existsSync, mkdirSync } = require("node:fs");
const assert = require("node:assert/strict");
const windows = process.platform === "win32";
assert(windows || process.platform === "darwin");
const home = windows
  ? join(process.env.LOCALAPPDATA, "Programs", "CarbonLedger VN")
  : "/Applications/CarbonLedger VN.app/Contents";
const QA_APP = join(
  home,
  windows ? "CarbonLedger VN.exe" : "MacOS/CarbonLedger VN",
);
const QA_RUNTIME = join(
  home,
  windows ? "resources/runtime" : "Resources/runtime",
);
process.chdir(resolve(__dirname, ".."));
mkdirSync(".native", { recursive: true });
assert(
  existsSync(QA_APP) && existsSync(QA_RUNTIME),
  "Missing installed desktop application",
);
const env = { ...process.env, QA_APP, QA_RUNTIME };
delete env.QA_LEDGER;
delete env.QA_IMAGE;
for (const test of ["esg-console/first-use.mjs", "tests/vault.cjs"]) {
  execFileSync(process.execPath, [test], {
    env,
    stdio: "inherit",
    timeout: 240000,
  });
}
if (windows) {
  const py = join(QA_RUNTIME, "jobs/python.exe");
  const code = [
    "from pathlib import Path",
    "from windows_reader import decode_local",
    "from winrt.windows.media.ocr import OcrEngine",
    "from winrt.windows.graphics.imaging import SoftwareBitmap",
    "from app.render import excel, word",
    "assert OcrEngine.try_create_from_user_profile_languages() is not None, 'Missing OCR language pack'",
    "row,=decode_local(Path('fixtures/generated/EVN01001.pdf').read_bytes(),'pdf')",
    "assert row['quantity']=='1212' and row['number']=='EVN01001'",
    "print('PASS bundled Windows PDF, Word, Excel and OCR engine availability')",
  ].join("\n");
  execFileSync(py, ["-B", "-X", "utf8", "-c", code], {
    env,
    stdio: "inherit",
    timeout: 60000,
  });
}
console.log("PASS installed desktop on", process.platform, process.arch);
