import {
  compile,
  isDiagnostic,
  relocate,
  match,
  search,
  type Treffer,
  type TrefferDiagnostic,
  type TrefferErrorCode,
} from "../lib/index.js";

const re: Treffer = compile("[0-9]+");
re.match("42") satisfies boolean;
re.search("a42b") satisfies boolean;

compile("^a.*z$", { anchors: true }) satisfies Treffer;
match("[0-9]+", "42") satisfies boolean;
search("[0-9]+", "a42b") satisfies boolean;

["TREFFER_SYNTAX", "TREFFER_MAX_TRANSITIONS"] satisfies TrefferErrorCode[];

// @ts-expect-error compile returns a matcher, not a boolean
compile("a") satisfies boolean;

// @ts-expect-error match returns a boolean, not a matcher
match("a", "a") satisfies Treffer;

// @ts-expect-error the matcher is frozen
re.match = () => true;

try {
  match("[", "a");
} catch (error: unknown) {
  if (isDiagnostic(error)) {
    const diagnostic: TrefferDiagnostic = error;
    diagnostic.code satisfies TrefferErrorCode | undefined;
    diagnostic.limit satisfies number | undefined;
    diagnostic.actual satisfies number | undefined;

    relocate(error, { prefix: "q: ", offset: 16 }) satisfies TrefferDiagnostic;
    relocate(error, { span: [16, 24] }) satisfies TrefferDiagnostic;

    // @ts-expect-error diagnostic metadata is readonly
    diagnostic.limit = 1;
  }
}
