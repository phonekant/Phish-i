// The dev-only score override must never be committed or shipped turned on, and the website-check
// readiness flag must be exactly the value this release ships.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEV_SCORE_OVERRIDE, DOMAIN_DETECTION_READY } from "../src/config.js";

test("DEV_SCORE_OVERRIDE is null (dev-only; set it back to null before committing)", () => {
  assert.equal(DEV_SCORE_OVERRIDE, null);
  const lines = readFileSync(new URL("../src/config.js", import.meta.url), "utf8").split("\n")
    .filter((line) => /\bDEV_SCORE_OVERRIDE\s*=/.test(line)).map((line) => line.trim());
  assert.deepEqual(lines, ["export const DEV_SCORE_OVERRIDE = null;"]); // same rule as package_extension.py
});

test("DOMAIN_DETECTION_READY is true (Caroline's website check is on)", () => {
  assert.equal(DOMAIN_DETECTION_READY, true);
  const lines = readFileSync(new URL("../src/config.js", import.meta.url), "utf8").split("\n")
    .filter((line) => /\bDOMAIN_DETECTION_READY\s*=/.test(line)).map((line) => line.trim());
  assert.deepEqual(lines, ["export const DOMAIN_DETECTION_READY = true;"]); // same rule as package_extension.py
});
