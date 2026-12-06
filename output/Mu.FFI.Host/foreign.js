import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export const argv = () => process.argv.slice(2);

export const readTextFile = (p) => () => {
  try {
    return { ok: true, value: fs.readFileSync(p, "utf8"), error: "" };
  } catch (err) {
    return { ok: false, value: "", error: String(err?.message ?? err) };
  }
};

export const readTextFilesPar = (paths) => () =>
  paths.map((p) => {
    try {
      return { path: p, ok: true, value: fs.readFileSync(p, "utf8"), error: "" };
    } catch (err) {
      return { path: p, ok: false, value: "", error: String(err?.message ?? err) };
    }
  });

export const statFilesPar = (paths) => () =>
  paths.map((p) => {
    try {
      const st = fs.statSync(p, { bigint: true });
      return {
        path: p,
        exists: true,
        mtimeNs: String(st.mtimeNs),
        size: Number(st.size),
      };
    } catch {
      return { path: p, exists: false, mtimeNs: "", size: 0 };
    }
  });

export const writeTextFile = (p) => (content) => () => {
  try {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content, "utf8");
    return { ok: true, error: "" };
  } catch (err) {
    return { ok: false, error: String(err?.message ?? err) };
  }
};

export const writeOutputsPar = (outputDir) => (quiet) => (items) => () => {
  try {
    for (const it of items) {
      const dir = path.join(outputDir, it.modName);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "corefn.json"), it.json, "utf8");
      if (!quiet) process.stderr.write(`Compiling ${it.modName}\n`);
    }
    return { ok: true, error: "" };
  } catch (err) {
    return { ok: false, error: String(err?.message ?? err) };
  }
};

export const writeFilesPar = (items) => () => {
  try {
    for (const it of items) {
      fs.mkdirSync(path.dirname(it.path), { recursive: true });
      fs.writeFileSync(it.path, it.content, "utf8");
    }
    return { ok: true, error: "" };
  } catch (err) {
    return { ok: false, error: String(err?.message ?? err) };
  }
};

let packCachePath = "";
let packCacheBuf = null;
let packCacheIndex = null;

function loadPack(packPath) {
  if (packCachePath === packPath && packCacheIndex !== null) return;
  let data;
  try {
    data = fs.readFileSync(packPath);
  } catch {
    packCachePath = packPath;
    packCacheBuf = null;
    packCacheIndex = new Map();
    return;
  }
  const idx = new Map();
  let pos = 0;
  while (pos + 8 <= data.length) {
    const kLen = data.readUInt32BE(pos);
    const vLen = data.readUInt32BE(pos + 4);
    pos += 8;
    if (pos + kLen + vLen > data.length) break;
    const k = data.subarray(pos, pos + kLen).toString("utf8");
    const vStart = pos + kLen;
    const vEnd = vStart + vLen;
    idx.set(k, [vStart, vEnd]);
    pos = vEnd;
  }
  packCachePath = packPath;
  packCacheBuf = data;
  packCacheIndex = idx;
}

export const packExistingKeys = (packPath) => () => {
  loadPack(packPath);
  return Array.from(packCacheIndex.keys());
};

export const readPackEntries = (packPath) => (keys) => () => {
  loadPack(packPath);
  return keys.map((k) => {
    const span = packCacheIndex.get(k);
    if (!span) return { path: k, ok: false, value: "", error: `missing pack entry: ${k}` };
    return { path: k, ok: true, value: packCacheBuf.subarray(span[0], span[1]).toString("utf8"), error: "" };
  });
};

export const writePackEntries = (packPath) => (reset) => (items) => () => {
  packCachePath = "";
  packCacheBuf = null;
  packCacheIndex = null;
  if (items.length === 0 && !reset) return { ok: true, error: "" };
  try {
    fs.mkdirSync(path.dirname(packPath), { recursive: true });
    const chunks = [];
    for (const it of items) {
      const kb = Buffer.from(it.path, "utf8");
      const vb = Buffer.from(it.content, "utf8");
      const hdr = Buffer.allocUnsafe(8);
      hdr.writeUInt32BE(kb.length, 0);
      hdr.writeUInt32BE(vb.length, 4);
      chunks.push(hdr, kb, vb);
    }
    const buf = Buffer.concat(chunks);
    if (reset) fs.writeFileSync(packPath, buf);
    else fs.appendFileSync(packPath, buf);
    return { ok: true, error: "" };
  } catch (err) {
    return { ok: false, error: String(err?.message ?? err) };
  }
};

export const mkdirAll = (p) => () => {
  try {
    fs.mkdirSync(p, { recursive: true });
    return { ok: true, error: "" };
  } catch (err) {
    return { ok: false, error: String(err?.message ?? err) };
  }
};

export const fileExists = (p) => () => fs.existsSync(p);

export const printLine = (s) => () => {
  process.stdout.write(s + "\n");
};

export const printErrLine = (s) => () => {
  process.stderr.write(s + "\n");
};

export const printErrText = (s) => () => {
  if (s.length > 0) process.stderr.write(s);
};

export const exitCode = (code) => () => {
  process.exit(code);
};

export const parseNumberImpl = (s) => {
  const v = Number(s);
  return Number.isFinite(v) ? { ok: true, value: v } : { ok: false, value: 0 };
};

export const parseHexIntImpl = (s) => {
  const cleaned = s.startsWith("0x") || s.startsWith("0X") ? s.slice(2) : s;
  const v = parseInt(cleaned, 16);
  return Number.isFinite(v) ? { ok: true, value: v | 0 } : { ok: false, value: 0 };
};

export const charFromCode = (code) => String.fromCodePoint(code);

export const escapeJsonString = (s) => JSON.stringify(s).slice(1, -1);

export const joinStrings = (sep) => (xs) => xs.join(sep);

export const joinInts = (sep) => (xs) => xs.join(sep);

export const newTypeTable = (_cap) => ({
  byJson: new Map(),
  byRef: new Map(),
  entries: [],
});

export const ttLookupPtr = (tb) => (v) => {
  const idx = tb.byRef.get(v);
  return idx === undefined ? -1 : idx;
};

export const ttIntern = (tb) => (v) => (json) => {
  let idx = tb.byJson.get(json);
  if (idx === undefined) {
    idx = tb.entries.length;
    tb.entries.push(json);
    tb.byJson.set(json, idx);
  }
  if (v !== null && (typeof v === "object" || typeof v === "function")) {
    tb.byRef.set(v, idx);
  }
  return idx;
};

export const ttInternNamed = (tb) => (v) => (prefix) => (s) =>
  ttIntern(tb)(v)(prefix + JSON.stringify(s) + "}");

export const ttInternUnary = (tb) => (v) => (prefix) => (id) =>
  ttIntern(tb)(v)(prefix + String(id) + "}");

export const ttInternAdt = (tb) => (v) => (fqn) => (args) =>
  ttIntern(tb)(v)('{"type":"Adt","fqn":' + JSON.stringify(fqn) + ',"args":[' + args.join(",") + "]}");

export const ttInternTypeApp = (tb) => (v) => (cid) => (args) =>
  ttIntern(tb)(v)('{"type":"TypeApp","constructor":' + String(cid) + ',"args":[' + args.join(",") + "]}");

export const ttInternFunc = (tb) => (v) => (args) => (retId) =>
  ttIntern(tb)(v)('{"type":"Func","args":[' + args.join(",") + '],"ret":' + String(retId) + "}");

export const ttInternRow = (tb) => (v) => (labels) => (typeIds) => (tailId) => {
  const fs = [];
  for (let i = 0; i < labels.length; i++) {
    fs.push('{"label":' + JSON.stringify(labels[i]) + ',"type":' + String(typeIds[i]) + "}");
  }
  return ttIntern(tb)(v)('{"type":"Row","fields":[' + fs.join(",") + '],"tail":' + (tailId < 0 ? "null" : String(tailId)) + "}");
};

export const ttInternForAll = (tb) => (v) => (vars) => (bodyId) =>
  ttIntern(tb)(v)('{"type":"ForAll","vars":' + JSON.stringify(vars) + ',"body":' + String(bodyId) + "}");

export const ttFormatConstraint = (fqn) => (args) =>
  '{"fqn":' + JSON.stringify(fqn) + ',"args":[' + args.join(",") + "]}";

export const ttInternConstrained = (tb) => (v) => (cs) => (bodyId) =>
  ttIntern(tb)(v)('{"type":"ConstrainedType","constraints":[' + cs.join(",") + '],"body":' + String(bodyId) + "}");

export const ttSeq = (tb) => (_idx) => tb;

export const ttEntriesJson = (tb) => "[" + tb.entries.join(",") + "]";

export const newPtrMemo = (_cap) => new Map();
export const ptrMemoApply = (m) => (f) => (v) => {
  if (v !== null && (typeof v === "object" || typeof v === "function")) {
    if (m.has(v)) return m.get(v);
    const res = f(v);
    m.set(v, res);
    return res;
  }
  return f(v);
};

export const newStrInterner = (_cap) => new Map();
export const strIntern = (m) => (s) => {
  const hit = m.get(s);
  if (hit !== undefined) return hit;
  const id = "#" + m.size;
  m.set(s, id);
  return id;
};

export const newStrBuf = (_cap) => ({ parts: [], lines: 0 });
export const sbWrite = (b) => (s) => { b.parts.push(s); return b; };
export const sbWriteInt = (b) => (n) => { b.parts.push(String(n)); return b; };
export const sbWriteJsonStr = (b) => (s) => { b.parts.push(JSON.stringify(s)); return b; };
export const sbWriteJsonStrArray = (b) => (xs) => {
  b.parts.push("[");
  for (let i = 0; i < xs.length; i++) {
    if (i > 0) b.parts.push(",");
    b.parts.push(JSON.stringify(xs[i]));
  }
  b.parts.push("]");
  return b;
};
export const sbWriteJsonIntArray = (b) => (xs) => {
  b.parts.push("[");
  for (let i = 0; i < xs.length; i++) {
    if (i > 0) b.parts.push(",");
    b.parts.push(String(xs[i]));
  }
  b.parts.push("]");
  return b;
};
export const sbWriteTypeTable = (b) => (tb) => {
  b.parts.push("[");
  for (let i = 0; i < tb.entries.length; i++) {
    if (i > 0) b.parts.push(",");
    b.parts.push(tb.entries[i]);
  }
  b.parts.push("]");
  return b;
};
export const sbReset = (b) => { b.parts.length = 0; b.lines = 0; return b; };
export const sbWriteLine = (b) => (s) => {
  if (b.lines > 0) b.parts.push("\n");
  b.parts.push(s);
  b.lines++;
  return b;
};
export const sbWriteEscapedLine = (b) => (s) => {
  if (b.lines > 0) b.parts.push("\n");
  b.parts.push(escapeLine(s));
  b.lines++;
  return b;
};
export const sbWriteIntLine = (b) => (n) => {
  if (b.lines > 0) b.parts.push("\n");
  b.parts.push(String(n));
  b.lines++;
  return b;
};
export const sbFinish = (b) => b.parts.join("");

export const computeAncestors = (depOffsets) => (depFlat) => (seeds) => {
  const n = depOffsets.length - 1;
  const visited = new Array(n > 0 ? n : 0).fill(false);
  const stack = [];
  for (const s of seeds) {
    if (s >= 0 && s < n && !visited[s]) {
      visited[s] = true;
      stack.push(s);
    }
  }
  while (stack.length > 0) {
    const u = stack.pop();
    const start = depOffsets[u];
    const end = depOffsets[u + 1];
    for (let k = start; k < end; k++) {
      const d = depFlat[k];
      if (d >= 0 && d < n && !visited[d]) {
        visited[d] = true;
        stack.push(d);
      }
    }
  }
  return visited;
};

let _asyncOutDir = "";
export const startAsyncOutputWriter = (outputDir) => () => {
  _asyncOutDir = outputDir;
  fs.mkdirSync(outputDir, { recursive: true });
  return 1;
};
export const enqueueOutputFile = (_tok) => (modName) => (jsonStr) =>
  writeOutputFileSync(_asyncOutDir)(modName)(jsonStr);
export const flushAsyncOutputWriter = (_after) => () => ({ ok: true, error: "" });

export const writeColdCache = (packPath) => (manifestPath) => (modKeys) => (ifaceStrs) => (instsStrs) => (manifestEntries) => () => {
  const items = [];
  for (let i = 0; i < modKeys.length; i++) {
    items.push({ path: modKeys[i] + ".iface", content: ifaceStrs[i] });
    if (instsStrs[i].length > 0) {
      items.push({ path: modKeys[i] + ".insts", content: instsStrs[i] });
    }
  }
  const r1 = writePackEntries(packPath)(true)(items)();
  if (!r1.ok) return r1;
  const manContent = "mu-externs-v2\n" + String(manifestEntries.length) + (manifestEntries.length > 0 ? "\n" + manifestEntries.join("\n") : "");
  return writeFilesPar([{ path: manifestPath, content: manContent }])();
};

export const buildDagPlan = (names) => (depCsvs) => {
  const n = names.length;
  const nameToIdx = new Map();
  for (let i = 0; i < n; i++) nameToIdx.set(names[i], i);
  const indegree = new Int32Array(n);
  const localDeps = Array.from({ length: n }, () => []);
  const rev = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    const seen = new Set();
    seen.add(i);
    if (depCsvs[i].length > 0) {
      for (const depName of depCsvs[i].split(",")) {
        const d = nameToIdx.get(depName);
        if (d !== undefined && !seen.has(d)) {
          seen.add(d);
          localDeps[i].push(d);
          indegree[i]++;
          rev[d].push(i);
        }
      }
    }
  }
  const ready = [];
  for (let i = 0; i < n; i++) if (indegree[i] === 0) ready.push(i);
  ready.sort((a, b) => (names[a] < names[b] ? -1 : names[a] > names[b] ? 1 : 0));
  const order = [];
  const posInOrder = new Int32Array(n);
  while (ready.length > 0) {
    const u = ready.shift();
    posInOrder[u] = order.length;
    order.push(u);
    let added = false;
    for (const v of rev[u]) {
      indegree[v]--;
      if (indegree[v] === 0) {
        ready.push(v);
        added = true;
      }
    }
    if (added) ready.sort((a, b) => (names[a] < names[b] ? -1 : names[a] > names[b] ? 1 : 0));
  }
  if (order.length < n) return { order: [-1], depOffsets: [0], depFlat: [] };
  const depOffsets = [0];
  const depFlat = [];
  for (let ni = 0; ni < n; ni++) {
    const orig = order[ni];
    for (const d of localDeps[orig]) depFlat.push(posInOrder[d]);
    depOffsets.push(depFlat.length);
  }
  return { order, depOffsets, depFlat };
};

export const writeOutputFileSync = (outputDir) => (modName) => (jsonStr) => {
  try {
    const modDir = path.join(outputDir, modName);
    fs.mkdirSync(modDir, { recursive: true });
    fs.writeFileSync(path.join(modDir, "corefn.json"), jsonStr, "utf8");
    return "";
  } catch (e) {
    return "mu: failed to write " + modName + ": " + String(e);
  }
};

export const printCompiledSummary = (outputDir) => (quiet) => (modNames) => () => {
  const n = modNames.length;
  if (quiet) {
    for (let i = 0; i < n; i++) {
      process.stderr.write(`[${i + 1} of ${n}] Compiling ${modNames[i]}\n`);
    }
  } else {
    for (let i = 0; i < n; i++) {
      process.stdout.write(`mu: compiled ${modNames[i]} -> ${outputDir}/${modNames[i]}/corefn.json\n`);
    }
  }
};

export const runDag = (_tok) => (_depOffsets) => (_depFlat) => (priorities) => (initEnv) => (workerFn) => (commitFn) => (isErrFn) => {
  const n = priorities.length;
  const out = new Array(n);
  let env = initEnv;
  for (let i = 0; i < n; i++) {
    const res = workerFn(env)(i);
    if (isErrFn(res)) return [res];
    out[i] = res;
    env = commitFn(res)(env);
  }
  return out;
};

export const mkLineBuf = (s) => s.split("\n");
export const lineBufLen = (b) => b.length;
export const lineBufAt = (idx) => (b) => (idx >= 0 && idx < b.length ? b[idx] : "");

export const escapeLine = (s) =>
  s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t");

export const splitLines = (s) => s.split("\n");

export const unescapeLine = (s) => {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && i + 1 < s.length) {
      i++;
      const c = s[i];
      if (c === "n") out += "\n";
      else if (c === "r") out += "\r";
      else if (c === "t") out += "\t";
      else out += c;
    } else {
      out += s[i];
    }
  }
  return out;
};

export const sha256Hex = (s) => crypto.createHash("sha256").update(s, "utf8").digest("hex");

export const stringToCodePoints = (s) => {
  const out = [];
  for (const ch of s) out.push(ch.codePointAt(0));
  return out;
};

export const codePointAt = (idx) => (cps) => (idx >= 0 && idx < cps.length ? cps[idx] : -1);

export const sliceCodePoints = (start) => (end) => (cps) => {
  const s = Math.max(0, start);
  const e = Math.min(cps.length, end);
  if (s >= e) return "";
  let out = "";
  for (let i = s; i < e; i++) out += String.fromCodePoint(cps[i]);
  return out;
};

export const codePointsToString = (cps) => {
  let out = "";
  for (let i = 0; i < cps.length; i++) out += String.fromCodePoint(cps[i]);
  return out;
};

export const newNativeCodePoints = (s) => {
  const cps = [];
  for (const ch of s) cps.push(ch.codePointAt(0));
  return { s, cps, isBmp: s.length === cps.length };
};

export const nativeCodePointsArray = (ncp) => ncp.cps;

export const nativeCodePointsSlice = (ncp) => (start) => (end) => {
  const s = Math.max(0, start);
  const e = Math.min(ncp.cps.length, end);
  if (s >= e) return "";
  if (ncp.isBmp) return ncp.s.slice(s, e);
  let out = "";
  for (let i = s; i < e; i++) out += String.fromCodePoint(ncp.cps[i]);
  return out;
};

export const isUnicodeLower = (cp) => /\p{Ll}/u.test(String.fromCodePoint(cp));
export const isUnicodeUpper = (cp) => /\p{Lu}/u.test(String.fromCodePoint(cp));
export const isUnicodeOp = (cp) =>
  cp >= 0x80 && /[\p{S}\p{P}]/u.test(String.fromCodePoint(cp));

export const parMap = (f) => (xs) => xs.map((x) => f(x));

export const topoSort = (names) => (depOffsets) => (depFlat) => {
  const n = names.length;
  const nameToIdx = new Map();
  for (let i = 0; i < n; i++) nameToIdx.set(names[i], i);
  const indegree = new Int32Array(n);
  const rev = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    const seen = new Set();
    seen.add(i);
    for (let k = depOffsets[i]; k < depOffsets[i + 1]; k++) {
      const d = nameToIdx.get(depFlat[k]);
      if (d !== undefined && !seen.has(d)) {
        seen.add(d);
        indegree[i]++;
        rev[d].push(i);
      }
    }
  }
  const ready = [];
  for (let i = 0; i < n; i++) if (indegree[i] === 0) ready.push(i);
  ready.sort((a, b) => (names[a] < names[b] ? -1 : names[a] > names[b] ? 1 : 0));
  const order = [];
  while (ready.length > 0) {
    const u = ready.shift();
    order.push(u);
    let added = false;
    for (const v of rev[u]) {
      indegree[v]--;
      if (indegree[v] === 0) {
        ready.push(v);
        added = true;
      }
    }
    if (added) ready.sort((a, b) => (names[a] < names[b] ? -1 : names[a] > names[b] ? 1 : 0));
  }
  return order.length < n ? [-1] : order;
};

function walkPurs(dir, prefix, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    const rel = prefix ? path.join(prefix, e.name) : e.name;
    let isDir = e.isDirectory();
    if (e.isSymbolicLink()) {
      try {
        isDir = fs.statSync(full).isDirectory();
      } catch {
        isDir = false;
      }
    }
    if (isDir) walkPurs(full, rel, out);
    else if (e.name.endsWith(".purs")) out.push(rel);
  }
}

export const expandGlobs = (patterns) => () => {
  const seen = new Set();
  const out = [];
  for (const pat of patterns) {
    const idx = pat.indexOf("**");
    if (idx >= 0) {
      const base = pat.slice(0, idx).replace(/\/+$/, "") || ".";
      const files = [];
      walkPurs(base, base === "." ? "" : base, files);
      files.sort();
      for (const f of files) {
        if (!seen.has(f)) {
          seen.add(f);
          out.push(f);
        }
      }
    } else if (fs.existsSync(pat)) {
      if (!seen.has(pat)) {
        seen.add(pat);
        out.push(pat);
      }
    }
  }
  return out;
};

export const finishProfile = () => {};
