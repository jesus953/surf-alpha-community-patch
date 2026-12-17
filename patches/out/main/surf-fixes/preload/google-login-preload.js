"use strict";
// surf-fix-46 (renderer): on accounts.google.com, while the tab presents the Firefox UA (35-clean-ua.js), remove the
// Chromium-only navigator.userAgentData so the page sees a consistent Firefox. Does nothing anywhere else.
(() => {
  try {
    if (location.protocol !== "https:" || location.hostname !== "accounts.google.com") return;
    if (!/ Firefox\/\d/.test(navigator.userAgent)) return;
    const { contextBridge, webFrame } = require("electron");
    const strip = () => { try { delete Navigator.prototype.userAgentData; } catch (e) {} };
    if (contextBridge && typeof contextBridge.executeInMainWorld === "function") contextBridge.executeInMainWorld({ func: strip });
    else webFrame.executeJavaScript("try { delete Navigator.prototype.userAgentData; } catch (e) {}");
  } catch (e) {}
})();
