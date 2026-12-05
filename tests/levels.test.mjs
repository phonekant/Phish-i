import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { levelOf, LEVELS } from "../src/scoring/levels.js";

const measured = JSON.parse(readFileSync(new URL("../classifier/releases/tiny-hashed-links-v1/levels.json", import.meta.url), "utf8"));

test("level boundaries: 29 low, 30 careful, 64 careful, 65 danger", () => {
  assert.equal(levelOf(1).name, "low");
  assert.equal(levelOf(29).name, "low");
  assert.equal(levelOf(30).name, "careful");
  assert.equal(levelOf(64).name, "careful");
  assert.equal(levelOf(65).name, "danger");
  assert.equal(levelOf(100).name, "danger");
});

test("levels.js matches the measured cut-offs in levels.json (danger = the model's threshold 65)", () => {
  assert.equal(LEVELS.find((l) => l.name === "low").to + 1, measured.level_starts.careful);
  assert.equal(LEVELS.find((l) => l.name === "careful").to + 1, measured.level_starts.danger);
  assert.equal(measured.level_starts.danger, 65);
});
