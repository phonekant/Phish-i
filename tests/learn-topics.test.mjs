// Each warning sign in the popup links to a Learn topic, and each linked topic is on the Learn page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadClassicScript } from "./classic-script.mjs";

const Advice = loadClassicScript("src/shared/advice.js", "PhishiAdvice");
const { TOPIC_OF } = await import("../src/learn/topics.js");
const learn = readFileSync(new URL("../src/learn/learn.js", import.meta.url), "utf8");
const pageTopics = new Set([...learn.matchAll(/^\s{4}id: "([a-z-]+)"/gm)].map((m) => m[1]));

test("every sign that the popup can show has a Learn topic", () => {
  const missing = Object.keys(Advice.SIGNALS).filter((id) => !TOPIC_OF[id]);
  assert.deepEqual(missing, []);
});

test("every linked topic is on the Learn page", () => {
  const missing = Object.values(TOPIC_OF).map(([topic]) => topic).filter((topic) => !pageTopics.has(topic));
  assert.deepEqual(missing, []);
});
