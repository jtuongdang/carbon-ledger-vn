const { ipcRenderer } = require("electron");
ipcRenderer.on("workspace", (_event, action) => {
  if (location.hostname === "127.0.0.1" && location.protocol === "http:")
    window.dispatchEvent(
      new CustomEvent("carbon-workspace", { detail: action }),
    );
});

if (process.isMainFrame && location.origin.startsWith("http://127.0.0.1:")) {
  const { contextBridge } = require("electron");
  contextBridge.exposeInMainWorld("carbonExport", (kind, bytes, name) =>
    ipcRenderer.invoke("carbon-save-report", kind, bytes, name),
  );
  contextBridge.exposeInMainWorld("carbonPrinters", () =>
    ipcRenderer.invoke("carbon-list-printers"),
  );
  contextBridge.exposeInMainWorld("carbonPrint", (options) =>
    ipcRenderer.invoke("carbon-print-report", options),
  );
}
