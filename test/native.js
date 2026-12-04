// ECMAScript oracle for the RFC subset the differential suites generate.
// I-Regexp `.` excludes only `\n` and `\r`, unlike ECMAScript's.

let takeEscape = (pattern, i, c) => {
  if (c !== "\\") return;
  return c + pattern[i + 1];
};

let inClass = (c, cls) => {
  if (c === "[") return true;
  if (c === "]") return false;
  return cls;
};

let mapChar = (c, cls) => (c === "." && !cls ? "[^\\n\\r]" : c);

export let native = (pattern, full) => {
  let out = "",
    cls = false;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    const escaped = takeEscape(pattern, i, c);
    if (escaped) {
      out += escaped;
      i++;
      continue;
    }
    cls = inClass(c, cls);
    out += mapChar(c, cls);
  }
  return new RegExp(full ? "^(?:" + out + ")$" : out, "u");
};

export const SUBJECTS = ["", "a", "ab", "bbb", "42", "Ä", "😀", "a\nb"];
