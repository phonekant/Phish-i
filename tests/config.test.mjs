// The dev-only score override must never be committed or shipped turned on.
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

test("DOMAIN_DETECTION_READY is a boolean", () => {
  assert.equal(typeof DOMAIN_DETECTION_READY, "boolean");
});
