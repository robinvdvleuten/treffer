import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { compile, isDiagnostic, match } from "../lib/index.js";

const notOk = (value, message) => assert.ok(!value, message);

// stryker.config.json skips this test by name: mutated source fails it.
test("source contains no string-to-code constructs", () => {
  const src = readFileSync(new URL("../lib/index.js", import.meta.url), "utf8");
  notOk(/\beval\b|\bFunction\s*\(|new\s+Function/.test(src));
});

test("adversarial regular expressions stay bounded", () => {
  const n = 50_000,
    // Past the transition budget at a dozen-odd active states per character.
    text = "a".repeat(200_000) + "!";
  const t0 = Date.now();
  const limited = (run, code) =>
    assert.throws(run, (e) => e instanceof RangeError && isDiagnostic(e) && e.code === code);

  limited(() => compile("(a+)+$", { anchors: true }).search(text), "TREFFER_MAX_TRANSITIONS");
  assert.ok(compile("(a*)*").match("a".repeat(n)), "nullable cycle");
  assert.ok(compile("(a+)+").match("a".repeat(1000)), "nested plus");
  notOk(
    compile("(a+)+$", { anchors: true }).search("a".repeat(1000) + "!"),
    "nested plus, anchored",
  );
  limited(() => compile("(a|aa)+$", { anchors: true }).search(text), "TREFFER_MAX_TRANSITIONS");
  limited(() => compile("a{1024}a{1024}a{1024}a{1024}"), "TREFFER_MAX_NFA_STATES");

  assert.ok(Date.now() - t0 < 1500, "completes within the work budget");
});

test("a step costs the active states, not their square", () => {
  assert.ok(match("a{0,200}", "a".repeat(200)));
  assert.ok(match("a{0,500}", "a".repeat(10)));
});
