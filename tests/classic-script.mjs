// Loads one of the extension's classic scripts (src/shared/advice.js, src/content/*.js) the way
// the browser does: run as a plain script, it puts its API on globalThis. require() can't be used,
// because the root package.json says "type": "module", so Node would load these files as ES modules.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

export function loadClassicScript(relativePath, globalName) {
  const file = fileURLToPath(new URL(`../${relativePath}`, import.meta.url));
  vm.runInThisContext(readFileSync(file, "utf8"), { filename: file });
  const api = globalThis[globalName];
  if (!api) throw new Error(`${relativePath} did not define globalThis.${globalName}`);
  return api;
}
