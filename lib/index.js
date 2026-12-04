/**
 * @import * as Api from './index.js'
 * @import { TrefferErrorCode } from './index.js'
 * @import { Store } from 'waarmerk'
 */
import { capped, mint, relocate as relocateFault, store } from "waarmerk";

/**
 * One compiled character predicate, `[test, literal]`. The literal is present
 * only where the predicate came from a single character — class range
 * endpoints need it.
 *
 * @internal
 * @typedef {[(x: string) => boolean, string?]} Matcher
 */

/**
 * The tuple-encoded AST, discriminated on its first element: 0 empty,
 * 1 predicate, 2 anchor (`true` for `$`), 3 concatenation, 4 alternation,
 * 5 quantified, where the upper bound is -1 for unbounded.
 *
 * @internal
 * @typedef {[0]
 *   | [1, (x: string, spend: () => void) => boolean]
 *   | [2, boolean]
 *   | [3, Node[]]
 *   | [4, Node[]]
 *   | [5, Node, number, number]} Node
 */

/**
 * A partial NFA, `[entry, exits]`: the state it starts at, plus the dangling
 * `[state, slot]` exits still waiting to be patched to a successor.
 *
 * @internal
 * @typedef {[number, [number, number][]]} Frag
 */

/**
 * One NFA state, `[kind, x, y, value]`: kind 0 splits to `x`/`y`, 1 consumes a
 * character matching `value`, 2 asserts an anchor (`value` is `true` for `$`),
 * 3 accepts.
 *
 * @internal
 * @typedef {[number, number, number, ((x: string, spend: () => void) => boolean) | boolean | undefined]} State
 */

/** A built machine, `[states, start, end]`. @internal @typedef {[State[], number, number]} Nfa */

/** @internal @typedef {Exclude<TrefferErrorCode, "TREFFER_SYNTAX">} Budget */

/** @type {Record<Budget, number>} */
const LIMITS = {
  TREFFER_MAX_PATTERN_SCALARS: 4096,
  TREFFER_MAX_GROUP_DEPTH: 64,
  TREFFER_MAX_QUANTIFIER_DIGITS: 6,
  TREFFER_MAX_REPETITIONS: 1024,
  TREFFER_MAX_NFA_STATES: 4096,
  TREFFER_MAX_SUBJECT_SCALARS: 1e6,
  TREFFER_MAX_TRANSITIONS: 1e6,
};

const PROP = /^(?:L[lmotu]?|M[cen]?|N[dlo]?|P[cdefios]?|Z[lps]?|S[ckmo]?|C[cfno]?)$/;

/** @type {(x: string) => boolean} */
const DASH = (x) => x === "-";

/** @type {Record<string, [number, number]>} */
const QUANT = { "*": [0, -1], "+": [1, -1], "?": [0, 1] };

/** @type {Store<TrefferErrorCode>} */
const diags = store("Treffer");

/** @type {typeof Api.isDiagnostic} */
export let isDiagnostic = diags.isDiagnostic;

/** @type {typeof Api.relocate} */
export let relocate = (diag, opts) => relocateFault(diags, diag, opts);

/**
 * UTF-16 offset of code-point index `n`: spans ship as string offsets, `chars`
 * holds code points. Error path only.
 *
 * @type {(n: number) => number}
 */
let at = (n) => chars.slice(0, n).join("").length;

/**
 * Throw a syntax diagnostic spanning code-point indices into `chars`, by
 * default the code point the cursor just consumed.
 *
 * `const`, not `let`: TypeScript only propagates a `never` return through
 * control-flow analysis when the callee binding cannot be reassigned.
 *
 * @type {(from?: number, to?: number) => never}
 */
const bad = (from = pos - 1, to = from + 1) => syntax(at(from), at(to));

/** Throw a syntax diagnostic spanning UTF-16 offsets. @type {(start: number, end: number) => never} */
const syntax = (start, end) =>
  mint(diags, SyntaxError, "Invalid I-Regexp", { code: "TREFFER_SYNTAX", start, end });

/**
 * Throw a budget's fault, its message named after the code. `NFA` is the one
 * initialism among the codes, so it is the one word lowercasing gets wrong.
 *
 * @type {(code: Budget, actual?: number) => never}
 */
const over = (code, actual) =>
  capped(
    diags,
    code.slice(12).toLowerCase().replace(/_/g, " ").replace("nfa", "NFA"),
    code,
    LIMITS[code],
    actual,
  );

/** @type {(value: number, code: Budget) => boolean} */
const within = (value, code) => value <= LIMITS[code] || over(code, value);

/**
 * Shared parser / NFA / matcher state, safe because compile and match are
 * synchronous.
 *
 * @type {string[]}
 */
let chars;
/** @type {number} */
let pos;
/** @type {number} */
let depth;
/** @type {boolean} */
let anchors;
/** @type {State[]} */
let states;
/** @type {number} */
let len;
/** @type {number} */
let steps;

/**
 * Check `subject`'s Unicode scalar values against budget `code`, rejecting
 * lone surrogates.
 *
 * @param {string} subject
 * @param {(j: number) => void} invalid Called with the offset of the lone surrogate.
 * @param {Budget} code
 */
let checkScalars = (subject, invalid, code) => {
  let count = 0;
  for (let j = 0; j < subject.length;) {
    const high = (subject.charCodeAt(j) & 0xfc00) === 0xd800;
    // oxlint-disable-next-line no-unused-expressions
    ((subject.charCodeAt(j + +high) & 0xfc00) === 0xdc00) === high || invalid(j);
    j += 1 + +high;
    within(++count, code);
  }
};

/** @param {string} close */
let expect = (close) => chars[pos++] === close || bad();

/**
 * @param {string} letter
 * @returns {Matcher}
 */
let unicodeProp = (letter) => {
  const from = ++pos;
  let name = "";
  while (pos < chars.length && chars[pos] !== "}") name += chars[pos++];
  expect("}");
  // oxlint-disable-next-line no-unused-expressions
  PROP.test(name) || bad(from, pos - 1);
  const re = new RegExp("^\\" + letter + "{" + name + "}$", "u");
  return [(char) => re.test(char)];
};

/** @returns {Matcher} */
let esc = () => {
  // Past the end this is `undefined`, which `includes` finds in no whitelist.
  const char = chars[pos++];
  if ((char === "p" || char === "P") && chars[pos] === "{") return unicodeProp(char);
  // oxlint-disable-next-line no-unused-expressions
  "()*+-.?[\\]^nrt{|}".includes(char) || bad();
  return solo("\n\r\t"["nrt".indexOf(char)] ?? char, "");
};

/**
 * @param {string | undefined} char
 * @param {string} banned
 * @returns {Matcher}
 */
let solo = (char, banned) => {
  // oxlint-disable-next-line no-unused-expressions
  (char != null && !banned.includes(char)) || bad();
  return [(x) => x === char, char];
};

/** @returns {Matcher} */
let one = () => (chars[pos] === "\\" ? (pos++, esc()) : solo(chars[pos++], "[]-"));

/**
 * @param {((x: string) => boolean)[]} preds
 * @param {Matcher} first
 */
let rangePred = (preds, first) => {
  pos++;
  const pair = [first, one()];
  // A statement-level `|| bad()` does not narrow, so the casts restate what it proves.
  const codePoint = (/** @type {Matcher} */ m) =>
    /** @type {number} */ (/** @type {string} */ (m[1]).codePointAt(0));
  // oxlint-disable-next-line no-unused-expressions
  (pair.every((m) => m[1] != null) && codePoint(pair[0]) <= codePoint(pair[1])) || bad();
  const [low, high] = pair.map(codePoint);
  preds.push((x) => {
    const n = /** @type {number} */ (x.codePointAt(0));
    return n >= low && n <= high;
  });
};

/**
 * @param {((x: string) => boolean)[]} preds
 */
let classItem = (preds) => {
  if (chars[pos] === "-" && chars[pos + 1] === "]") return (preds.push(DASH), pos++);
  const first = one();
  if (chars[pos] === "-" && chars[pos + 1] !== "]") rangePred(preds, first);
  else preds.push(first[0]);
};

/** @returns {Node} */
let cls = () => {
  const neg = chars[pos] === "^",
    preds = /** @type {((x: string) => boolean)[]} */ ([]);
  pos += +neg;
  // oxlint-disable-next-line no-unused-expressions
  if (chars[pos] === "-") (preds.push(DASH), pos++);
  while (pos < chars.length && chars[pos] !== "]") classItem(preds);
  // oxlint-disable-next-line no-unused-expressions
  preds.length ? expect("]") : bad();
  return [1, (char, spend) => neg !== preds.some((p) => (spend(), p(char)))];
};

/** @returns {number} */
let number = () => {
  let value = 0,
    digits = 0;
  // Past the end `chars[pos]` is `undefined`, which compares false against both.
  while (chars[pos] >= "0" && chars[pos] <= "9") {
    within(++digits, "TREFFER_MAX_QUANTIFIER_DIGITS");
    value = value * 10 + +chars[pos++];
    within(value, "TREFFER_MAX_REPETITIONS");
  }
  // oxlint-disable-next-line no-unused-expressions
  digits || bad(pos);
  return value;
};

/** @type {() => Node} */
let alt;

/** @returns {Node} */
let atom = () => {
  const char = chars[pos++];
  if (char !== "(") {
    if (char === "[") return cls();
    if (char === "\\") return [1, esc()[0]];
    if (char === ".") return [1, (/** @type {string} */ x) => x !== "\n" && x !== "\r"];
    if (anchors && (char === "^" || char === "$")) return [2, char === "$"];
    return [1, solo(char, "()[]|*+?{}")[0]];
  }
  within(++depth, "TREFFER_MAX_GROUP_DEPTH");
  const n = alt();
  expect(")");
  depth--;
  return n;
};

/** @returns {[number, number]} */
let brace = () => {
  const from = pos++;
  const lo = number();
  const hi = chars[pos] !== "," ? lo : (pos++, chars[pos] === "}" ? -1 : number());
  expect("}");
  // oxlint-disable-next-line no-unused-expressions
  hi < 0 || lo <= hi || bad(from, pos);
  return [lo, hi];
};

/** @returns {Node} */
let piece = () => {
  const a = atom(),
    q = QUANT[chars[pos]];
  if (q) pos++;
  else if (chars[pos] !== "{") return a;
  const [lo, hi] = q || brace();
  return [5, a, lo, hi];
};

/**
 * @param {3 | 4} kind
 * @param {Node[]} v
 * @param {() => Node | false} step The next item, or `false` past the last.
 * @returns {Node}
 */
let list = (kind, v, step) => {
  for (let n; (n = step());) v.push(n);
  return v.length > 1 ? [kind, v] : (v[0] ?? [0]);
};

/** @returns {Node} */
let branch = () =>
  list(3, [], () => pos < chars.length && chars[pos] !== "|" && chars[pos] !== ")" && piece());

alt = () => list(4, [branch()], () => chars[pos] === "|" && (pos++, branch()));

/**
 * @param {string} src
 * @param {boolean} wantAnchors
 * @returns {Node}
 */
let parse = (src, wantAnchors) => {
  // Rejects without scanning, so it has no `actual` to report.
  // oxlint-disable-next-line no-unused-expressions
  src.length <= LIMITS.TREFFER_MAX_PATTERN_SCALARS * 2 || over("TREFFER_MAX_PATTERN_SCALARS");
  checkScalars(src, (j) => syntax(j, j + 1), "TREFFER_MAX_PATTERN_SCALARS");
  chars = Array.from(src);
  pos = depth = 0;
  anchors = wantAnchors;
  const out = alt();
  // oxlint-disable-next-line no-unused-expressions
  pos === chars.length || bad(pos);
  return out;
};

/**
 * @param {number} t
 * @param {number} [x]
 * @param {number} [y]
 * @param {State[3]} [v]
 * @returns {number}
 */
let addState = (t, x = -1, y = -1, v) => {
  within(states.length + 1, "TREFFER_MAX_NFA_STATES");
  return states.push([t, x, y, v]) - 1;
};

/** @param {[number, number][]} o @param {number} x */
let patch = (o, x) => o.forEach(([j, k]) => (states[j][k] = x));

/**
 * @param {number} t
 * @param {State[3]} [v]
 * @returns {Frag}
 */
let leaf = (t, v) => {
  const j = addState(t, -1, -1, v);
  return [j, [[j, 1]]];
};

/** @param {Frag} a @param {Frag} b @returns {Frag} */
let cat = (a, b) => (patch(a[1], b[0]), [a[0], b[1]]);

/**
 * @param {Frag} a
 * @param {number} from
 * @param {number} to
 * @param {(a: Frag, k: number) => Frag} step
 * @returns {Frag}
 */
let repeat = (a, from, to, step) => {
  for (let k = from; k < to; k++) a = step(a, k);
  return a;
};

/**
 * @param {Node[]} list
 * @param {(a: Frag, b: Frag) => Frag} join
 * @returns {Frag}
 */
let fold = (list, join) =>
  repeat(visit(list[0]), 1, list.length, (a, k) => join(a, visit(list[k])));

/** @type {(n: Node) => Frag} */
let visit;

/**
 * One more optional copy of `body` after `a`, behind a split.
 *
 * @param {Frag} a
 * @param {Node} body
 * @returns {Frag}
 */
let optional = (a, body) => {
  const b = visit(body),
    j = addState(0, b[0]);
  return (patch(a[1], j), [a[0], b[1].concat([[j, 2]])]);
};

/** @param {any} n @returns {Frag} */
let quantified = (n) => {
  const a = repeat(n[2] ? visit(n[1]) : leaf(0), 1, n[2], (f) => cat(f, visit(n[1])));
  if (n[3] >= 0) return repeat(a, n[2], n[3], (f) => optional(f, n[1]));
  const b = visit(n[1]),
    j = addState(0, b[0]);
  return (patch(a[1].concat(b[1]), j), [a[0], [[j, 2]]]);
};

// AST tags 0-2 double as the NFA kind of their one state; keep the numberings aligned.
visit = (n) =>
  n[0] < 3
    ? leaf(n[0], /** @type {any} */ (n)[1])
    : n[0] === 3
      ? fold(/** @type {any} */ (n)[1], cat)
      : n[0] === 4
        ? fold(/** @type {any} */ (n)[1], (a, b) => [addState(0, a[0], b[0]), a[1].concat(b[1])])
        : quantified(n);

const spend = () => within(++steps, "TREFFER_MAX_TRANSITIONS");

/**
 * @param {Set<number>} set
 * @param {number} j
 * @param {number} at
 * @param {number[]} todo
 */
let enqueue = (set, j, at, todo) => {
  const state = states[j];
  if (state[0] === 0) todo.push(state[1], state[2]);
  // oxlint-disable-next-line no-unused-expressions
  else if (state[0] === 2) at === len * +(/** @type {boolean} */ (state[3])) && todo.push(state[1]);
  else set.add(j);
};

/**
 * @param {Set<number>} set
 * @param {Set<number>} seen shared by every closure into `set`, so a step costs O(states)
 * @param {number} root
 * @param {number} at
 */
let add = (set, seen, root, at) => {
  const todo = [root];
  while (todo.length) {
    const j = /** @type {number} */ (todo.pop());
    if (j < 0 || seen.has(j)) continue;
    seen.add(j);
    spend();
    enqueue(set, j, at, todo);
  }
};

/**
 * @param {string} str
 * @param {Nfa} nfa
 * @param {boolean} full
 */
let scan = (str, nfa, full) => {
  let at = 0,
    cur = /** @type {Set<number>} */ (new Set()),
    seen = /** @type {Set<number>} */ (new Set());
  for (;;) {
    // oxlint-disable-next-line no-unused-expressions
    (full && at > 0) || add(cur, seen, nfa[1], at);
    if (cur.has(nfa[2]) && (!full || at === len)) return true;
    if (at === len) return false;
    const char = String.fromCodePoint(/** @type {number} */ (str.codePointAt(at))),
      next = /** @type {Set<number>} */ (new Set()),
      nextSeen = /** @type {Set<number>} */ (new Set());
    cur.forEach((j) => {
      spend();
      const state = states[j];
      if (
        state[0] === 1 &&
        /** @type {(x: string, spend: () => void) => boolean} */ (state[3])(char, spend)
      )
        add(next, nextSeen, state[1], at + char.length);
    });
    [cur, seen] = [next, nextSeen];
    at += char.length;
  }
};

/**
 * @param {Nfa} nfa
 * @param {string} str
 * @param {boolean} full
 * @returns {boolean}
 */
let run = (nfa, str, full) => {
  // oxlint-disable-next-line no-unused-expressions
  typeof str === "string" || mint(diags, TypeError, "Subject must be a string");
  checkScalars(
    str,
    () => mint(diags, TypeError, "Subject must contain Unicode scalar values"),
    "TREFFER_MAX_SUBJECT_SCALARS",
  );
  [states, len, steps] = [nfa[0], str.length, 0];
  return scan(str, nfa, full);
};

/** @type {typeof Api.compile} */
export let compile = (pattern, options) => {
  // oxlint-disable-next-line no-unused-expressions
  typeof pattern === "string" || mint(diags, TypeError, "Pattern must be a string");
  if (options != null && typeof options !== "object")
    mint(diags, TypeError, "Options must be an object");
  const wantAnchors = options?.anchors ?? false;
  // oxlint-disable-next-line no-unused-expressions
  typeof wantAnchors === "boolean" || mint(diags, TypeError, "anchors must be a boolean");
  const ast = parse(pattern, wantAnchors);
  states = /** @type {State[]} */ ([]);
  const f = visit(ast),
    end = addState(3);
  patch(f[1], end);
  const nfa = /** @type {Nfa} */ ([states, f[0], end]);
  return Object.freeze({
    /** @param {string} subject */
    match: (subject) => run(nfa, subject, true),
    /** @param {string} subject */
    search: (subject) => run(nfa, subject, false),
  });
};

/** @type {typeof Api.match} */
export let match = (pattern, subject, options) => compile(pattern, options).match(subject);

/** @type {typeof Api.search} */
export let search = (pattern, subject, options) => compile(pattern, options).search(subject);
