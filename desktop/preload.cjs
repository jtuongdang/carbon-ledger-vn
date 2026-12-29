const { ipcRenderer } = require("electron");
ipcRenderer.on("workspace", (_event, action) => {
  if (location.hostname === "127.0.0.1" && location.protocol === "http:")
    window.dispatchEvent(
      new CustomEvent("carbon-workspace", { detail: action }),
    );
});

if (process.isMainFrame && location.origin.startsWith("http://127.0.0.1:")) {
  require("electron").contextBridge.exposeInMainWorld(
    "carbonExport",
    (kind, bytes) => ipcRenderer.invoke("carbon-save-report", kind, bytes),
  );
}
