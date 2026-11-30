// Entry file for the browser build of the tested SCRIBE core (web/src/core).
// scripts/build-scribe-core.mjs bundles it into lib/scribe-core/core.generated.js.
// Only pieces the demo uses are exported. Nothing here changes the core.
export { parseMath, parseCandidates, ParseError } from "../../web/src/core/math/parser"
export { analyse } from "../../web/src/core/math/ambiguity"
export { toLatex, toPlain, toText, speak } from "../../web/src/core/math/print"
export { numericallyEqual, equivalent, evaluate, simplify } from "../../web/src/core/math/cas"
export { stripIds, assignIds, equalAst, freeSymbols, mapChildren, add, mul, div, neg, num, sym, eq } from "../../web/src/core/math/ast"
export { checkDimensions, dimOf, formatUnit, formatDim, FORCE, MASS, ACCEL, DIMLESS } from "../../web/src/core/physics/units"
export { parsePartEdit, applyPartEdit, parseUndo, normaliseCommand, partsOf } from "../../web/src/core/edit"
