const { ipcRenderer } = require("electron");
ipcRenderer.on("workspace", (_event, action) => {
  if (location.hostname === "127.0.0.1" && location.protocol === "http:")
    window.dispatchEvent(
      new CustomEvent("carbon-workspace", { detail: action }),
    );
});
