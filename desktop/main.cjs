const { app, BrowserWindow, Menu, dialog, session } = require("electron");
const { join } = require("node:path");
const native = require("./native.cjs");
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
  } catch {
    if (!win || win.isDestroyed() || quitting || busy) return;
    await shutdown();
    const { response } = await dialog.showMessageBox(win, {
      type: "warning",
      title: name,
      message: "Không thể mở sổ kiểm kê trên máy này.",
      detail:
        "Kiểm tra dung lượng đĩa và quyền ghi. Không xóa thư mục dữ liệu. Nhật ký nằm tại " +
        join(home, "desktop.log"),
      buttons: ["Thử lại", "Thoát"],
      cancelId: 1,
    });
    if (response === 0) return connect();
    app.quit();
  }
}

async function manageData(recover) {
  if (busy || !service || quitting || !win) return;
  busy = true;
  const vault = require("./vault.cjs");
  let restart = false;
  try {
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
    const ext = process.platform === "win32" ? "clbackup" : "dmg";
    const filters = [{ name: "Bản sao mã hóa", extensions: [ext] }];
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
      );
      detail = "Sổ trước khi phục hồi nằm tại " + old;
    } else {
      await vault.backup(home, choice.filePath, password, root);
      detail = choice.filePath;
    }
    await dialog.showMessageBox(win, {
      message: recover ? "Đã phục hồi dữ liệu" : "Đã sao lưu và kiểm tra tệp",
      detail,
    });
  } catch (e) {
    dialog.showErrorBox(name, "Thao tác chưa hoàn tất. " + e.message);
  } finally {
    busy = false;
    if (restart) await connect();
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
function create() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 660,
    title: name,
    backgroundColor: "#e7eff9",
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
