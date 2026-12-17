// Rebuild an asar replacing/adding packed files, keeping every other entry (and the unpacked set) exactly as is.
// usage: node asar-swap.js <in.asar> <out.asar> <srcRoot> <rel1> [rel2 ...]   (rel = path inside the asar, / separated)
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const [inA, outA, srcRoot, ...rels] = process.argv.slice(2);
const buf = fs.readFileSync(inA);
const headerPickleSize = buf.readUInt32LE(4);            // size pickle: [u32 4][u32 headerPickleSize]
const strLen = buf.readInt32LE(12);                      // header pickle: [u32 payload][i32 len][json][pad]
const json = buf.toString("utf8", 16, 16 + strLen);
const header = JSON.parse(json);
const dataStart = 8 + headerPickleSize;
const BLOCK = 4 * 1024 * 1024;
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const integrity = (b) => { const blocks = []; for (let i = 0; i < b.length; i += BLOCK) blocks.push(sha(b.subarray(i, i + BLOCK))); if (!blocks.length) blocks.push(sha(Buffer.alloc(0))); return { algorithm: "SHA256", hash: sha(b), blockSize: BLOCK, blocks }; };
// replacements
const repl = new Map(rels.map((r) => [r, fs.readFileSync(path.join(srcRoot, r))]));
const entries = []; // [node, rel]
(function walk(node, rel) {
  for (const [name, n] of Object.entries(node.files)) {
    const r = rel ? rel + "/" + name : name;
    if (n.files) walk(n, r); else if (!n.unpacked && n.offset !== undefined) entries.push([n, r]);
  }
})(header, "");
// add new files
for (const r of rels) {
  if (entries.some(([, er]) => er === r)) continue;
  const parts = r.split("/"); let node = header;
  for (const p of parts.slice(0, -1)) { node.files[p] = node.files[p] || { files: {} }; node = node.files[p]; if (!node.files) throw new Error("not a dir: " + p); }
  const n = { size: 0, offset: "0" }; node.files[parts.at(-1)] = n; entries.push([n, r]); n.__new = true;
}
entries.sort((a, b) => (a[0].__new ? 1 : 0) - (b[0].__new ? 1 : 0) || Number(a[0].offset) - Number(b[0].offset));
const chunks = []; let off = 0, changed = 0;
for (const [n, r] of entries) {
  let b;
  if (repl.has(r)) { b = repl.get(r); n.integrity = integrity(b); changed++; }
  else b = buf.subarray(dataStart + Number(n.offset), dataStart + Number(n.offset) + n.size);
  delete n.__new; n.size = b.length; n.offset = String(off); off += b.length; chunks.push(b);
}
const hj = Buffer.from(JSON.stringify(header), "utf8");
const pad = (4 - (hj.length % 4)) % 4;
const hp = Buffer.alloc(8 + hj.length + pad); hp.writeUInt32LE(4 + hj.length + pad, 0); hp.writeInt32LE(hj.length, 4); hj.copy(hp, 8);
const sp = Buffer.alloc(8); sp.writeUInt32LE(4, 0); sp.writeUInt32LE(hp.length, 4);
fs.writeFileSync(outA, Buffer.concat([sp, hp, ...chunks]));
console.log("entries", entries.length, "replaced/added", changed, "->", outA);
