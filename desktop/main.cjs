const {
  app,
  BrowserWindow,
  Menu,
  dialog,
  session,
  safeStorage,
  ipcMain,
  powerMonitor,
} = require("electron");
const { join } = require("node:path");
const native = require("./native.cjs");
const keys = require("./keys.cjs");
const fs = require("node:fs");
const name = "CarbonLedger VN";
app.setName(name);
const profile =
  app.commandLine.getSwitchValue("user-data-dir") ||
  join(app.getPath("appData"), name + " Desktop");
require("node:fs").mkdirSync(profile, { recursive: true, mode: 0o700 });
app.setPath("userData", profile);
const home = join(profile, "ledger");
const root = app.isPackaged
  ? join(process.resourcesPath, "runtime")
  : join(__dirname, "../.native/runtime");
let busy = false;
let win,
  origin = "",
  service,
  starting,
  quitting = false;

async function shutdown() {
  await starting?.catch(() => {});
  await service?.close();
  service = null;
  starting = null;
  origin = "";
}
app.on("before-quit", (event) => {
  event.preventDefault();
  if (quitting || busy) return;
  quitting = true;
  shutdown().finally(() => app.exit());
});
async function connect() {
  if (!win || win.isDestroyed() || quitting || busy) return;
  await win.loadFile(join(__dirname, "startup.html"));
  try {
    require("./vault.cjs").sweep(home);
  } catch {
    dialog.showErrorBox(
      name,
      "Chưa dọn được bản phục hồi tạm. Kiểm tra và tháo ảnh đĩa CarbonLedger Backup trong Tiện ích ổ đĩa.",
    );
  }
  try {
    starting ??= native.start(root, home, {
      onFailure: () => {
        if (!quitting) {
          dialog.showErrorBox(
            name,
            "Một dịch vụ cục bộ đã dừng. Hãy mở lại ứng dụng. Nhật ký nằm tại " +
              join(home, "desktop.log"),
          );
          app.quit();
        }
      },
    });
    service = await starting;
    origin = service.origin;
    if (!quitting && win && !win.isDestroyed()) await win.loadURL(origin);
  } catch (error) {
    if (!win || win.isDestroyed() || quitting || busy) return;
    await shutdown();
    const newer = error.code === "NEWER_LEDGER";
    const locked = error.code === "KEYS_LOCKED";
    const { response } = await dialog.showMessageBox(win, {
      type: "warning",
      title: name,
      message: newer
        ? "Sổ này được tạo bởi bản CarbonLedger VN mới hơn."
        : locked
          ? "Không mở được khóa của sổ trong kho khóa hệ điều hành."
          : "Không thể mở sổ kiểm kê trên máy này.",
      detail: newer
        ? "Cài lại bản mới nhất để mở sổ. Không xóa thư mục dữ liệu."
        : locked
          ? "Mở khóa máy, chọn Cho phép khi hệ điều hành hỏi quyền truy cập khóa của CarbonLedger VN, rồi chọn Thử lại. Nếu sổ được chép từ máy hoặc tài khoản khác, hãy phục hồi từ bản sao .clbackup. Không xóa thư mục dữ liệu."
          : "Kiểm tra dung lượng đĩa và quyền ghi. Không xóa thư mục dữ liệu. Nhật ký nằm tại " +
            join(home, "desktop.log"),
      buttons: newer
        ? ["Thử lại", "Thoát"]
        : ["Thử lại", "Thoát", "Phục hồi từ bản sao…"],
      cancelId: 1,
    });
    if (response === 0) return connect();
    if (!newer && response === 2) return manageData(true, true);
    app.quit();
  }
}

async function manageData(recover, emergency = false) {
  if (busy || locking || quitting || !win || (!service && !emergency)) return;
  busy = true;
  const vault = require("./vault.cjs");
  let restart = false;
  try {
    if (emergency) {
      if (service || recover !== true)
        throw Error("Không thể phục hồi khi sổ đang mở.");
      if (await vault.inUse(home)) throw Error("Sổ vẫn đang được sử dụng.");
    } else {
      const headers = { "X-Desktop": service.token };
      const setup = await (
        await fetch(origin + "/api/setup", { headers })
      ).json();
      const [cookie] = await session.defaultSession.cookies.get({
        url: origin,
        name: "carbon_session",
      });
      const identity = await fetch(origin + "/api/me", {
        headers: {
          ...headers,
          Cookie: cookie ? "carbon_session=" + cookie.value : "",
        },
        redirect: "error",
      });
      const owner = identity.ok ? await identity.json() : null;
      if (
        !(recover === true && setup.required) &&
        !(owner?.name === "hse" && owner.strong)
      ) {
        dialog.showErrorBox(
          name,
          "Đăng nhập hse và bật xác thực hai bước trước khi quản lý bản sao lưu.",
        );
        return;
      }
    }
    if (recover === "check") {
      const result = await service.inspect();
      await dialog.showMessageBox(win, {
        message: "Kho dữ liệu toàn vẹn",
        detail:
          "Đã xác minh " +
          result.documents +
          " chứng từ và " +
          result.reports +
          " báo cáo trên máy.",
      });
      return;
    }
    const ext = "clbackup";
    const filters = [
      {
        name: "Bản sao mã hóa",
        extensions:
          recover && process.platform === "darwin" ? [ext, "dmg"] : [ext],
      },
    ];
    const choice = recover
      ? await dialog.showOpenDialog(win, {
          properties: ["openFile"],
          filters,
          title: "Chọn bản sao do chính bạn tạo",
        })
      : await dialog.showSaveDialog(win, {
          filters,
          title: "Lưu bản sao mã hóa",
          defaultPath: join(
            app.getPath("documents"),
            "CarbonLedger-" + Date.now() + "." + ext,
          ),
        });
    if (choice.canceled) return;
    const password = await vault.prompt(
      recover
        ? "Mật khẩu bản sao lưu"
        : "Mật khẩu sao lưu mới, từ 15 đến 128 ký tự",
    );
    if (password === undefined) return;
    if (
      !recover &&
      (password.length < 15 ||
        password.length > 128 ||
        password !== (await vault.prompt("Nhập lại mật khẩu bản sao lưu")))
    ) {
      dialog.showErrorBox(name, "Mật khẩu không hợp lệ hoặc chưa trùng khớp.");
      return;
    }
    const ok = await dialog.showMessageBox(win, {
      type: "warning",
      message: recover
        ? "Chỉ phục hồi bản sao tin cậy do bạn tạo. Sổ hiện tại sẽ được giữ riêng."
        : "Lưu mật khẩu riêng. Mất mật khẩu sẽ không mở được bản sao.",
      detail: "Ứng dụng sẽ đóng phiên làm việc. Các thay đổi chưa lưu sẽ mất.",
      buttons: ["Hủy", recover ? "Phục hồi" : "Sao lưu"],
      cancelId: 0,
      defaultId: 0,
    });
    if (ok.response !== 1) return;
    if (!recover) await service.inspect();
    restart = true;
    await win.loadFile(join(__dirname, "startup.html"));
    await shutdown();
    await session.defaultSession.clearStorageData({ storages: ["cookies"] });
    let detail;
    if (recover) {
      const old = await vault.restore(
        home,
        choice.filePaths[0],
        password,
        root,
        async () => {
          const { response } = await dialog.showMessageBox(win, {
            type: "warning",
            message: "Kho khóa hệ điều hành chưa sẵn sàng.",
            detail:
              "Bản sao đã được kiểm tra. Nếu tiếp tục, khóa của sổ phục hồi nằm trong tệp chỉ tài khoản máy này đọc được, cho đến lần sao lưu thành công kế tiếp. Chọn Hủy để giữ nguyên sổ hiện tại.",
            buttons: ["Hủy", "Phục hồi"],
            cancelId: 0,
            defaultId: 0,
          });
          return response === 1;
        },
      );
      detail = old
        ? "Sổ trước khi phục hồi nằm tại " + old
        : "Máy này chưa có sổ trước đó.";
      if (!keys.protectedFile(join(home, "keys.json")))
        detail +=
          "\nKhóa của sổ chưa được bảo vệ bằng kho khóa hệ điều hành. Hãy mở kho khóa rồi sao lưu lại.";
    } else {
      await vault.backup(home, choice.filePath, password, root);
      detail = choice.filePath;
      if (keys.available()) {
        try {
          keys.protect(home);
          detail +=
            "\nKhóa của sổ trên máy đã được bảo vệ bằng kho khóa hệ điều hành.";
        } catch {
          detail +=
            "\nChưa thể bảo vệ khóa trên máy. Kiểm tra kho khóa hệ điều hành.";
        }
      } else
        detail +=
          "\nKho khóa hệ điều hành chưa khả dụng. Hãy bảo vệ thư mục sổ.";
    }
    await dialog.showMessageBox(win, {
      message: recover ? "Đã phục hồi dữ liệu" : "Đã sao lưu và kiểm tra tệp",
      detail,
    });
  } catch (e) {
    dialog.showErrorBox(name, "Thao tác chưa hoàn tất. " + e.message);
  } finally {
    busy = false;
    if (restart || emergency) await connect();
    if (pendingLock) await lockWorkspace();
  }
}
let pendingLock = false;
let locking = false;
async function lockWorkspace() {
  pendingLock = busy;
  if (busy || locking || !service || !win || quitting) return;
  locking = true;
  const current = service;
  try {
    await win.loadFile(join(__dirname, "startup.html"));
    await session.defaultSession.clearStorageData({ storages: ["cookies"] });
    await current.sql("-c", "DELETE FROM ledger.local_sessions");
    if (current === service && win && !quitting) await win.loadURL(origin);
  } catch {
    // Never redisplay a potentially authenticated page after a failed lock.
    app.quit();
  } finally {
    locking = false;
  }
}
function command(key) {
  return () => win?.webContents.send("workspace", key);
}
function installMenu() {
  const nav = [
    "Trang chủ",
    "Xác minh chứng từ",
    "Sổ phát thải",
    "Khóa kỳ và xuất báo cáo",
  ];
  const groups = [
    {
      label: "Nghiệp vụ",
      submenu: [
        ...nav.map((label, i) => ({
          label,
          accelerator: "CmdOrCtrl+" + (i + 1),
          click: command(i),
        })),
        { label: "Kiểm kê mở rộng", accelerator: "Alt+5", click: command(4) },
        {
          label: "Mở thư mục kết nối",
          click: async () => {
            try {
              const folder = join(profile, "connections");
              require("node:fs").mkdirSync(folder, {
                recursive: true,
                mode: 0o700,
              });
              const error = await require("electron").shell.openPath(folder);
              if (error) throw Error();
            } catch {
              dialog.showErrorBox(
                name,
                "Không mở được thư mục kết nối trên máy.",
              );
            }
          },
        },
        { type: "separator" },
        {
          label: "Đóng thẻ",
          accelerator: "CmdOrCtrl+W",
          click: command("close"),
        },
        {
          label: "Làm mới phân hệ",
          accelerator: "CmdOrCtrl+R",
          click: command("refresh"),
        },
        {
          label: "Khóa phiên làm việc",
          accelerator: "CmdOrCtrl+Shift+L",
          click: lockWorkspace,
        },
        { label: "Kết nối lại", click: connect },
      ],
    },
    {
      label: "Quản trị",
      submenu: [
        {
          label: "Danh mục hệ số",
          accelerator: "CmdOrCtrl+5",
          click: command("references"),
        },
        {
          label: "Bảo mật tài khoản",
          accelerator: "CmdOrCtrl+,",
          click: command("security"),
        },
        { label: "Doanh nghiệp mới", click: command("company") },
        { type: "separator" },
        { label: "Kiểm tra kho dữ liệu…", click: () => manageData("check") },
        { label: "Sao lưu mã hóa…", click: () => manageData(false) },
        { label: "Phục hồi bản sao…", click: () => manageData(true) },
      ],
    },
    {
      label: "Chỉnh sửa",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "Cửa sổ",
      submenu: [
        { role: "minimize" },
        { role: "zoom" },
        { role: "togglefullscreen" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
      ],
    },
    {
      label: "Trợ giúp",
      submenu: [
        { label: "Phím tắt", click: command("help") },
        {
          label: "Giấy phép và kích hoạt…",
          click: () => require("./activation.cjs").show(win, profile, false),
        },
        {
          label: "Xác minh bản cập nhật…",
          click: () => require("./activation.cjs").show(win, profile, true),
        },
      ],
    },
  ];
  if (process.platform === "darwin") groups.unshift({ role: "appMenu" });
  Menu.setApplicationMenu(Menu.buildFromTemplate(groups));
}
// Only a trusted main window may ask the user to save a report.
// The renderer cannot supply a destination on the user's filesystem.
let exporting = false;
function reportWindow(event) {
  if (
    !win ||
    !service ||
    !event.senderFrame ||
    event.sender !== win.webContents ||
    event.senderFrame !== win.webContents.mainFrame ||
    new URL(event.senderFrame.url).origin !== origin
  )
    throw Error("Invalid report request");
  return win;
}
ipcMain.handle("carbon-list-printers", async (event) => {
  const window = reportWindow(event);
  return (await window.webContents.getPrintersAsync()).map(
    ({ name, displayName, isDefault }) => ({ name, displayName, isDefault }),
  );
});
ipcMain.handle("carbon-print-report", async (event, settings) => {
  const window = reportWindow(event);
  if (
    exporting ||
    typeof settings?.deviceName !== "string" ||
    settings.deviceName.length > 512 ||
    !Number.isInteger(settings.copies) ||
    settings.copies < 1 ||
    settings.copies > 99 ||
    typeof settings.duplex !== "boolean"
  )
    throw Error("Invalid print settings");
  exporting = true;
  try {
    if (
      settings.deviceName &&
      !(await window.webContents.getPrintersAsync()).some(
        (p) => p.name === settings.deviceName,
      )
    )
      throw Error("Printer unavailable");
    return await new Promise((resolve, reject) => {
      window.webContents.print(
        {
          silent: false,
          color: false,
          pageSize: "A4",
          printBackground: true,
          margins: { marginType: "none" },
          copies: settings.copies,
          duplexMode: settings.duplex ? "longEdge" : "simplex",
          ...(settings.deviceName ? { deviceName: settings.deviceName } : {}),
        },
        (success, reason) => {
          if (success) resolve("printed");
          else if (/cancel/i.test(reason || "")) resolve("cancelled");
          else reject(Error("Unable to print"));
        },
      );
    });
  } finally {
    exporting = false;
  }
});
ipcMain.handle("carbon-save-report", async (event, kind, bytes, label) => {
  const window = reportWindow(event);
  if (exporting || !["pdf", "docx", "xlsx"].includes(kind))
    throw Error("Invalid export");
  if (
    kind !== "pdf" &&
    (!(bytes instanceof Uint8Array) ||
      bytes.length > 64000000 ||
      bytes[0] !== 80 ||
      bytes[1] !== 75 ||
      bytes[2] !== 3 ||
      bytes[3] !== 4)
  )
    throw Error("Invalid Office document");
  exporting = true;
  try {
    const content =
      kind === "pdf"
        ? await window.webContents.printToPDF({
            printBackground: true,
            preferCSSPageSize: true,
            pageSize: "A4",
            margins: { top: 0, bottom: 0, left: 0, right: 0 },
          })
        : bytes;
    const choice = await dialog.showSaveDialog(window, {
      title: "Lưu bản in · CarbonLedger VN",
      defaultPath: join(
        app.getPath("documents"),
        (typeof label === "string" && /^[A-Za-z0-9-]{1,76}$/.test(label)
          ? label
          : "CarbonLedger") +
          "-" + new Date().toISOString().slice(0, 10) + "." + kind,
      ),
      filters: [{ name: kind.toUpperCase(), extensions: [kind] }],
      properties: ["createDirectory", "showOverwriteConfirmation"],
    });
    if (choice.canceled || !choice.filePath) return false;
    if (!choice.filePath.toLowerCase().endsWith("." + kind))
      throw Error("Invalid extension");
    const tmp =
      choice.filePath + "." + require("node:crypto").randomUUID() + ".tmp";
    try {
      await fs.promises.writeFile(tmp, content, { flag: "wx", mode: 0o600 });
      await fs.promises.rename(tmp, choice.filePath);
    } finally {
      await fs.promises.unlink(tmp).catch(() => {});
    }
    return true;
  } finally {
    exporting = false;
  }
});
function create() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 660,
    title: name,
    backgroundColor: "#ffffff",
    show: false,
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      webviewTag: false,
      devTools: !app.isPackaged,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== origin) event.preventDefault();
  });
  win.webContents.on("will-redirect", (event, url) => {
    if (new URL(url).origin !== origin) event.preventDefault();
  });
  win.webContents.on("will-attach-webview", (event) => event.preventDefault());
  win.once("ready-to-show", () => win.show());
  win.on("close", (event) => {
    if (busy) event.preventDefault();
  });
  win.on("closed", () => {
    win = null;
  });
  connect();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (win) {
      win.restore();
      win.focus();
    } else if (app.isReady()) create();
  });
  app.whenReady().then(() => {
    keys.configure(safeStorage);
    powerMonitor.on("lock-screen", lockWorkspace);
    powerMonitor.on("suspend", lockWorkspace);
    let idleLocked = false;
    setInterval(() => {
      if (powerMonitor.getSystemIdleTime() < 900) idleLocked = false;
      else if (!idleLocked) {
        idleLocked = true;
        void lockWorkspace();
      }
    }, 5000).unref();
    session.defaultSession.setPermissionCheckHandler(() => false);
    session.defaultSession.webRequest.onBeforeSendHeaders(
      { urls: ["http://127.0.0.1/*"] },
      (details, done) => {
        if (service && new URL(details.url).origin === origin)
          details.requestHeaders["X-Desktop"] = service.token;
        done({ requestHeaders: details.requestHeaders });
      },
    );
    session.defaultSession.webRequest.onBeforeRequest(
      { urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] },
      (details, done) => {
        done({ cancel: new URL(details.url).origin !== origin });
      },
    );
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, done) =>
      done(false),
    );
    session.defaultSession.on("will-download", (event, item) => {
      const url = new URL(item.getURL());
      if (url.origin !== origin || !url.pathname.startsWith("/api/")) {
        event.preventDefault();
        return;
      }
      item.setSaveDialogOptions({
        title: "Lưu tệp từ CarbonLedger VN",
        defaultPath: join(app.getPath("downloads"), item.getFilename()),
      });
      item.once("done", (_event, state) => {
        if (state === "interrupted")
          dialog.showErrorBox(name, "Tải tệp gián đoạn. Hãy thử lại.");
      });
    });
    installMenu();
    create();
    app.on("activate", () => {
      if (!win) create();
    });
  });
  app.on("window-all-closed", () => app.quit());
}
