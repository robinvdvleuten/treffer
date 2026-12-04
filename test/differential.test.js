import assert from "node:assert/strict";
import test from "node:test";
import { compile } from "../lib/index.js";
import { native, SUBJECTS } from "./native.js";

test("safe RFC subset agrees with ECMAScript mapping", () => {
  const patterns = [
    "",
    "a",
    ".",
    "a*",
    "(a|b)+",
    "[a-z]{0,3}",
    "[^a]+",
    "\\p{L}+",
    "\\P{N}+",
    "[-a]+",
    "(ab|){1,3}",
  ];

  for (const pattern of patterns) {
    const re = compile(pattern);
    for (const subject of SUBJECTS) {
      assert.strictEqual(
        re.match(subject),
        native(pattern, true).test(subject),
        "match " + pattern + " / " + JSON.stringify(subject),
      );
      assert.strictEqual(
        re.search(subject),
        native(pattern, false).test(subject),
        "search " + pattern + " / " + JSON.stringify(subject),
      );
    }
  }
});
