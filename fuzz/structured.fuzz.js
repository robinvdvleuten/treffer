import assert from "node:assert/strict";
import { FuzzedDataProvider } from "@jazzer.js/core";
import { compile } from "../lib/index.js";
import { native, SUBJECTS } from "../test/native.js";

const ATOM = ["a", "b", ".", "[a-z]", "[^b]", "[-a]", "\\p{L}", "\\P{N}", "😀"];
const pick = (data, values) => values[data.consumeIntegralInRange(0, values.length - 1)];

let pattern = (data, depth) => {
  const a = pick(data, ATOM);
  if (!depth || data.remainingBytes < 2) return a;
  const k = data.consumeIntegralInRange(0, 4);
  if (k === 0) return pattern(data, depth - 1) + pattern(data, depth - 1);
  if (k === 1) return `(${pattern(data, depth - 1)}|${pattern(data, depth - 1)})`;
  if (k === 2) return `(${pattern(data, depth - 1)})${pick(data, ["*", "+", "?"])}`;
  if (k === 3) {
    const lo = data.consumeIntegralInRange(0, 3);
    return `${a}{${lo},${data.consumeIntegralInRange(lo, 5)}}`;
  }
  return `(${pattern(data, depth - 1)}|)`;
};

export function fuzz(input) {
  const data = new FuzzedDataProvider(input);
  const p = pattern(data, 3);
  const re = compile(p);

  for (const [name, full] of [
    ["match", true],
    ["search", false],
  ]) {
    const expected = SUBJECTS.map((x) => native(p, full).test(x));
    const actual = SUBJECTS.map((x) => re[name](x));
    assert.deepStrictEqual(actual, expected, name + " mismatch for " + p);
    assert.deepStrictEqual(
      SUBJECTS.map((x) => re[name](x)),
      actual,
      "non-deterministic " + name,
    );
  }

  const anchored = compile("^" + p + "$", { anchors: true });
  const actual = SUBJECTS.map((x) => anchored.search(x));
  const expected = SUBJECTS.map((x) => native(p, true).test(x));
  assert.deepStrictEqual(actual, expected, "anchor mismatch for " + p);
}
