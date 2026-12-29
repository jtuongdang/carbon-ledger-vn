const { execFileSync } = require("node:child_process");
if (process.platform === "darwin") {
  const bundle =
    "release/CarbonLedger VN-darwin-" + process.arch + "/CarbonLedger VN.app";
  execFileSync("/usr/bin/ditto", [
    "../.native/runtime",
    bundle + "/Contents/Resources/runtime",
  ]);
  execFileSync("/usr/bin/plutil", [
    "-replace",
    "LSMinimumSystemVersion",
    "-string",
    "15.0",
    bundle + "/Contents/Info.plist",
  ]);
  const runtime = bundle + "/Contents/Resources/runtime";
  const fs = require("node:fs");
  for (const path of [
    "api/Carbon.pdb",
    "pg/include",
    "pg/lib/postgresql/pgxs",
    "pg/lib/pkgconfig",
  ])
    fs.rmSync(runtime + "/" + path, { recursive: true, force: true });
  for (const item of fs.readdirSync(runtime + "/pg/bin"))
    if (
      ![
        "postgres",
        "initdb",
        "psql",
        "createdb",
        "pg_restore",
        "pg_dump",
        "pg_ctl",
      ].includes(item)
    )
      fs.unlinkSync(runtime + "/pg/bin/" + item);
  for (const item of fs.readdirSync(runtime + "/pg/lib"))
    if (!["postgresql", "libpq.5.dylib"].includes(item))
      fs.unlinkSync(runtime + "/pg/lib/" + item);
  const pq = runtime + "/pg/lib/libpq.5.dylib";
  execFileSync("install_name_tool", ["-id", "@rpath/libpq.5.dylib", pq]);
  execFileSync("codesign", ["-f", "-s", "-", pq]);
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", bundle]);
  execFileSync("codesign", ["--verify", "--deep", "--strict", bundle]);
}
