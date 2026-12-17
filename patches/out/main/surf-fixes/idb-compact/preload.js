"use strict";
// [surf-fix 40] Bridge for the IndexedDB compaction worker page (see ../40-idb-compact.js).
const { contextBridge, ipcRenderer } = require("electron");

const arg = process.argv.find((a) => a.startsWith("--surf-idb-token="));
const token = arg ? arg.split("=")[1] : "";
const call = (name, ...args) => ipcRenderer.invoke("surf-idb-" + token + ":" + name, ...args);

contextBridge.exposeInMainWorld("surfIdb", {
  start: () => call("start"),
  exported: (data) => call("exported", data),
  done: (result) => call("done", result),
});
