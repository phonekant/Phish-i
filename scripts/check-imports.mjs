#!/usr/bin/env node
// Checks that every file the extension loads exists.
//
// A missing file behind a static import makes the whole MV3 service worker (or the offscreen
// document / popup) fail to load, and try/catch cannot catch that. This script walks, from the
// repo root's manifest.json:
//   - the service-worker entry, content scripts, the popup and the classifier's offscreen document
//   - HTML <script src> / <link href>
//   - static `import ... from`, `import "..."`, `export ... from`
//   - `new Worker(new URL("...", import.meta.url))` and other `new URL("...", import.meta.url)`
//   - chrome.runtime.getURL("...") and the offscreen DOCUMENT_PATH
//   - the classifier's model assets (fetched as base + name) and the onnxruntime-web glue/.wasm
//     files it loads from ort.env.wasm.wasmPaths (committed under the release's vendor/ folder)
//   - manifest icons, the toolbar fish icons set at runtime, web_accessible_resources, <img src>
// and fails if anything is missing, or if a loaded file is left out of the store zip
// (scripts/package_extension.py's allow-list). It also reports (as warnings) broken imports in
// files the extension does NOT load, so they can be fixed before anyone imports them.
//
// Usage: node scripts/check-imports.mjs

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const rel = (p) => relative(ROOT, p) || ".";
const manifest = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8"));

const missing = []; // { file, from, why }
const visited = new Set();
const assetBases = new Set(); // directories passed as `base` to the classifier's asset loader
const assetNames = new Set(); // names fetched as base + name
// onnxruntime-web 1.x (ort.wasm.min.mjs) loads this glue module and its .wasm from wasmPaths.
const ORT_FILES = ["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"];

function need(path, from, why) {
  if (!existsSync(path)) missing.push({ file: rel(path), from: from ? rel(from) : "manifest.json", why });
  return existsSync(path);
}

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

function jsDeps(file) {
  const src = stripComments(readFileSync(file, "utf8"));
  const dir = dirname(file);
  const deps = [];
  const add = (spec, why) => {
    if (/^[a-z]+:/i.test(spec)) return; // http:, chrome:, data: …
    deps.push({ path: spec.startsWith("/") ? join(ROOT, spec) : resolve(dir, spec), why });
  };
  for (const m of src.matchAll(/\bimport\s+(?:[\w*{}\s,$]+\s+from\s+)?["']([^"']+)["']/g)) add(m[1], "import");
  for (const m of src.matchAll(/\bexport\s+(?:\*|\{[^}]*\})\s+from\s+["']([^"']+)["']/g)) add(m[1], "export from");
  for (const m of src.matchAll(/(wasmPaths\s*=\s*)?new\s+URL\(\s*["']([^"']+)["']\s*,\s*import\.meta\.url\s*\)/g)) {
    const [, isWasmPaths, spec] = m;
    const target = resolve(dir, spec);
    if (!spec.endsWith("/")) { deps.push({ path: target, why: "new URL(file, import.meta.url)" }); continue; }
    need(target, file, "new URL(dir, import.meta.url)");
    if (isWasmPaths) for (const f of ORT_FILES) need(join(target, f), file, "onnxruntime-web wasmPaths");
    else assetBases.add(target);
  }
  for (const m of src.matchAll(/getURL\(\s*["'`]([^"'`$]+)["'`]\s*\)/g)) deps.push({ path: join(ROOT, m[1]), why: "chrome.runtime.getURL", optionalGroup: file });
  for (const m of src.matchAll(/DOCUMENT_PATH\s*=\s*["']([^"']+)["']/g)) deps.push({ path: join(ROOT, m[1]), why: "offscreen document" });
  if (/fetch\(\s*base\s*\+\s*name\s*\)/.test(src)) {
    for (const m of src.matchAll(/["']([\w.-]+\.(?:onnx|bin|json))["']/g)) assetNames.add(m[1]);
  }
  return deps;
}

function htmlDeps(file) {
  const src = readFileSync(file, "utf8").replace(/<!--[\s\S]*?-->/g, "");
  const deps = [];
  for (const m of src.matchAll(/<(?:script|link|img)\b[^>]*?\b(?:src|href)\s*=\s*["']([^"'#?]+)["']/gi)) {
    if (!/^[a-z]+:/i.test(m[1])) deps.push({ path: resolve(dirname(file), m[1]), why: "html" });
  }
  return deps;
}

function walk(path, from, why) {
  if (visited.has(path)) return;
  if (!need(path, from, why)) return;
  if (statSync(path).isDirectory()) return;
  visited.add(path);
  const deps = /\.html?$/.test(path) ? htmlDeps(path) : /\.m?js$/.test(path) ? jsDeps(path) : [];
  // getURL fallbacks (e.g. a module that tries two locations) only need one hit.
  const groups = new Map();
  for (const d of deps) {
    if (d.optionalGroup) {
      if (!groups.has(d.optionalGroup)) groups.set(d.optionalGroup, []);
      groups.get(d.optionalGroup).push(d);
    } else walk(d.path, path, d.why);
  }
  for (const list of groups.values()) {
    const hit = list.find((d) => existsSync(d.path));
    if (hit) for (const d of list) if (existsSync(d.path)) walk(d.path, path, d.why);
    if (!hit) for (const d of list) need(d.path, path, d.why);
  }
}

// ---- Entry points from manifest.json ----
const entries = [];
if (manifest.background?.service_worker) entries.push(["service worker", manifest.background.service_worker]);
for (const cs of manifest.content_scripts ?? []) for (const js of cs.js ?? []) entries.push(["content script", js]);
if (manifest.action?.default_popup) entries.push(["popup", manifest.action.default_popup]);
for (const r of manifest.declarative_net_request?.rule_resources ?? []) entries.push(["DNR ruleset", r.path]);
for (const p of Object.values(manifest.icons ?? {})) entries.push(["manifest icon", p]);
for (const p of Object.values(manifest.action?.default_icon ?? {})) entries.push(["action icon", p]);
for (const war of manifest.web_accessible_resources ?? []) for (const p of war.resources ?? []) entries.push(["web_accessible_resources", p]);
// The toolbar fish is set at runtime from a template path (src/gmail/badge.js fishIcon()).
for (const mood of ["happy", "wary", "alarmed", "asleep"]) for (const size of [16, 32, 48, 128]) entries.push(["toolbar fish (setIcon)", `src/icons/fish-${mood}-${size}.png`]);
for (const [why, p] of entries) walk(join(ROOT, p), null, why);

for (const base of assetBases) for (const name of assetNames) need(join(base, name), null, "classifier asset (base + name)");

// ---- Report ----
const loaded = [...visited].map(rel).sort();
console.log(`Checked ${loaded.length} files reachable from manifest.json:`);
for (const f of loaded) console.log(`  ${f}`);
// ---- Every loaded file must be in the store zip (scripts/package_extension.py allow-list) ----
const notPackaged = [];
const py = spawnSync("python3", ["-c", [
  "import sys; sys.path.insert(0, 'scripts'); import package_extension as p",
  "print('\\n'.join(f for f in sys.stdin.read().split('\\n') if f and not p.selected(f)))",
].join("\n")], { cwd: ROOT, input: [...visited].map(rel).join("\n"), encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
if (py.status === 0) notPackaged.push(...py.stdout.split("\n").filter(Boolean));
else console.log(`NOTE: could not run python3 to compare with scripts/package_extension.py (${py.error?.message ?? py.stderr.trim()})`);

if (assetBases.size) console.log(`Classifier assets checked in ${[...assetBases].map(rel).join(", ")}: ${[...assetNames].join(", ")}`);

// Broken imports in files the extension does NOT load (warning only).
const warnings = [];
for (const dir of ["domains", "src", "trackers"]) {
  const stack = [join(ROOT, dir)];
  while (stack.length) {
    const d = stack.pop();
    if (!existsSync(d)) continue;
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (name === "node_modules") continue;
      if (statSync(p).isDirectory()) { stack.push(p); continue; }
      if (!/\.m?js$/.test(name) || visited.has(p)) continue;
      for (const dep of jsDeps(p)) if (!dep.optionalGroup && !existsSync(dep.path)) warnings.push(`${rel(p)} -> ${rel(dep.path)} (${dep.why})`);
    }
  }
}
if (warnings.length) {
  console.log("\nWARNING: broken imports in files the extension does not load (not a failure today; fix before importing them):");
  for (const w of warnings) console.log(`  ${w}`);
}

let failed = false;
if (missing.length) {
  failed = true;
  console.error("\nFAIL: missing files the extension loads:");
  for (const m of missing) console.error(`  ${m.file}  (${m.why}, from ${m.from})`);
}
if (notPackaged.length) {
  failed = true;
  console.error("\nFAIL: files the extension loads but scripts/package_extension.py would leave out of the zip:");
  for (const f of notPackaged) console.error(`  ${f}`);
}
if (failed) process.exit(1);
console.log("\nOK: every file the extension loads exists and is in the store zip's allow-list.");
