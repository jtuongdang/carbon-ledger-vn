const { dialog, clipboard, app, shell } = require("electron");
const { join } = require("node:path"),
  fs = require("node:fs");
const { license, device, read, update } = require("./entitlement.cjs");
async function show(win, profile, check) {
  try {
    if (check) {
      const pick = await dialog.showOpenDialog(win, {
        title: "Chọn bộ cài có tệp .clupdate bên cạnh",
        properties: ["openFile"],
        filters: [
          {
            name: "Bộ cài",
            extensions: [process.platform === "win32" ? "exe" : "dmg"],
          },
        ],
      });
      if (pick.canceled) return;
      const path = pick.filePaths[0];
      const version = await update(path, app.getVersion());
      const result = await dialog.showMessageBox(win, {
        message: "Đã xác minh gói " + version,
        detail:
          "Đã kiểm tra chữ ký tệp .clupdate và nội dung bộ cài. Sao lưu dữ liệu rồi thoát ứng dụng trước khi cài.",
        buttons: ["Đóng", "Hiện bộ cài"],
      });
      if (result.response === 1) shell.showItemInFolder(path);
      return;
    }
    const file = join(profile, "license.clvn"),
      id = device(profile);
    let status = "Bản nội bộ · Chưa kích hoạt";
    if (fs.existsSync(file)) {
      try {
        const v = license(read(file), id);
        status =
          "Cấp cho " +
          v.customer +
          "\nCó hiệu lực đến hết " +
          v.until +
          " (UTC)";
      } catch {
        status = "Giấy phép hết hạn hoặc không hợp lệ · Bản nội bộ";
      }
    }
    const result = await dialog.showMessageBox(win, {
      message: "CarbonLedger VN " + app.getVersion(),
      detail: status + "\n\nMã cài đặt\n" + id,
      buttons: ["Đóng", "Sao chép mã", "Nhập giấy phép…"],
      defaultId: 0,
      cancelId: 0,
    });
    if (result.response === 1) clipboard.writeText(id);
    if (result.response !== 2) return;
    const pick = await dialog.showOpenDialog(win, {
      properties: ["openFile"],
      filters: [{ name: "Giấy phép CarbonLedger VN", extensions: ["clvn"] }],
    });
    if (pick.canceled) return;
    const raw = read(pick.filePaths[0]),
      v = license(raw, id);
    const tmp = file + "." + require("node:crypto").randomUUID();
    fs.writeFileSync(tmp, raw, { flag: "wx", mode: 0o600 });
    fs.renameSync(tmp, file);
    await dialog.showMessageBox(win, {
      message: "Đã kích hoạt cho " + v.customer,
      detail: "Hạn sử dụng đến hết " + v.until + " (UTC).",
    });
  } catch (e) {
    dialog.showErrorBox(
      "CarbonLedger VN",
      e.code === "ENOENT"
        ? "Không tìm thấy tệp hoặc chữ ký .clupdate đi kèm."
        : e instanceof SyntaxError
          ? "Sai định dạng tệp."
          : e.message,
    );
  }
}
module.exports = { show };
