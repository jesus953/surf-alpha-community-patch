"use strict";
// [surf-fix 40] Worker page: export -> (main backs up + wipes) -> import -> verify, for every IndexedDB of file://.
// The backup is the untouched export; oversized tab histories are only trimmed while re-importing.
const TAB_HISTORY_CAP = 100;

const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const txDone = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error("aborted")); });

function openExisting(name) {
  return new Promise((res, rej) => {
    const r = indexedDB.open(name);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error("blocked: " + name));
  });
}

// Blobs live in the origin's blob store, which the wipe deletes: turn them into plain bytes first.
async function packBlobs(v, seen = new WeakSet()) {
  if (v instanceof Blob) {
    return { __surfBlob: 1, type: v.type, name: v instanceof File ? v.name : undefined, lastModified: v instanceof File ? v.lastModified : undefined, data: await v.arrayBuffer() };
  }
  if (!v || typeof v !== "object" || seen.has(v) || v instanceof Date || ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return v;
  seen.add(v);
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = await packBlobs(v[i], seen); return v; }
  if (v instanceof Map) { for (const [k, x] of v) v.set(k, await packBlobs(x, seen)); return v; }
  if (v instanceof Set) return v;
  for (const k of Object.keys(v)) v[k] = await packBlobs(v[k], seen);
  return v;
}
function unpackBlobs(v, seen = new WeakSet()) {
  if (!v || typeof v !== "object" || seen.has(v) || v instanceof Date || ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return v;
  if (v.__surfBlob === 1) {
    return v.name !== undefined ? new File([v.data], v.name, { type: v.type, lastModified: v.lastModified }) : new Blob([v.data], { type: v.type });
  }
  seen.add(v);
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = unpackBlobs(v[i], seen); return v; }
  if (v instanceof Map) { for (const [k, x] of v) v.set(k, unpackBlobs(x, seen)); return v; }
  if (v instanceof Set) return v;
  for (const k of Object.keys(v)) v[k] = unpackBlobs(v[k], seen);
  return v;
}

// Old tabs may carry thousands of history ids; keep a window around the current entry.
function trimTab(t) {
  const s = t && t.historyStackIds;
  if (!Array.isArray(s) || s.length <= TAB_HISTORY_CAP) return false;
  const idx = typeof t.currentHistoryIndex === "number" ? t.currentHistoryIndex : s.length - 1;
  let start = Math.max(0, s.length - TAB_HISTORY_CAP);
  if (idx < start) start = Math.max(0, idx - Math.floor(TAB_HISTORY_CAP / 2));
  t.historyStackIds = s.slice(start, start + TAB_HISTORY_CAP);
  t.currentHistoryIndex = Math.min(Math.max(idx - start, 0), t.historyStackIds.length - 1);
  return true;
}

async function exportAll() {
  const out = [];
  for (const info of await indexedDB.databases()) {
    const db = await openExisting(info.name);
    const entry = { name: db.name, version: db.version, stores: [] };
    try {
      for (const sn of Array.from(db.objectStoreNames)) {
        const tx = db.transaction(sn, "readonly");
        const st = tx.objectStore(sn);
        const meta = {
          name: sn, keyPath: st.keyPath, autoIncrement: st.autoIncrement,
          indexes: Array.from(st.indexNames).map((n) => { const ix = st.index(n); return { name: n, keyPath: ix.keyPath, unique: ix.unique, multiEntry: ix.multiEntry }; }),
        };
        const [values, keys] = await Promise.all([req(st.getAll()), req(st.getAllKeys())]);
        await txDone(tx);
        entry.stores.push({ ...meta, values, keys });
      }
    } finally { db.close(); }
    out.push(entry);
  }
  for (const d of out) for (const s of d.stores) s.values = await packBlobs(s.values);
  return { dbs: out };
}

async function importAll(data) {
  const stats = { trimmedTabs: 0 };
  for (const d of data.dbs) {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open(d.name, d.version);
      r.onupgradeneeded = () => {
        const db = r.result;
        for (const s of d.stores) {
          const opts = { autoIncrement: !!s.autoIncrement };
          if (s.keyPath !== null && s.keyPath !== undefined) opts.keyPath = s.keyPath;
          const st = db.createObjectStore(s.name, opts);
          for (const ix of s.indexes) st.createIndex(ix.name, ix.keyPath, { unique: ix.unique, multiEntry: ix.multiEntry });
        }
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
      r.onblocked = () => rej(new Error("blocked: " + d.name));
    });
    try {
      for (const s of d.stores) {
        if (!s.values.length) { stats[d.name + "/" + s.name] = 0; continue; }
        const tx = db.transaction(s.name, "readwrite");
        const st = tx.objectStore(s.name);
        const inline = s.keyPath !== null && s.keyPath !== undefined;
        const isTabs = d.name === "HorizonDatabase" && s.name === "tabs";
        s.values.forEach((v, i) => { const val = unpackBlobs(v); if (isTabs && trimTab(val)) stats.trimmedTabs++; inline ? st.put(val) : st.put(val, s.keys[i]); });
        await txDone(tx);
        const tx2 = db.transaction(s.name, "readonly");
        const n = await req(tx2.objectStore(s.name).count());
        if (n !== s.values.length) throw new Error("count mismatch " + d.name + "/" + s.name + ": " + n + " != " + s.values.length);
        stats[d.name + "/" + s.name] = n;
      }
    } finally { db.close(); }
  }
  return stats;
}

(async () => {
  let phase = "start";
  try {
    const start = await window.surfIdb.start();
    let data;
    if (start.mode === "restore") {
      data = start.data;
    } else {
      phase = "export";
      data = await exportAll();
      phase = "backup";
      await window.surfIdb.exported(data);
    }
    phase = "import";
    const stats = await importAll(data);
    await window.surfIdb.done({ ok: true, stats });
  } catch (e) {
    await window.surfIdb.done({ ok: false, phase, error: String((e && e.stack) || e) });
  }
})();
