// Demo 4, Code (build-spec M7): the IR and the payload shapes shared by the compiler,
// the renderers, the text parsers and the interpreter. Types only.

export type BinOp = '+' | '-' | '*' | '/' | '//' | '%' | '<' | '<=' | '>' | '>=' | '==' | '!=';

/** One expression language for the IR, for both text parsers and for the interpreter. */
export type Expr =
  | { k: 'num'; v: number; f?: boolean } // f: a float literal such as 3.0
  | { k: 'var'; name: string }
  | { k: 'bool'; v: boolean }
  | { k: 'none' }
  | { k: 'bin'; op: BinOp; l: Expr; r: Expr }
  | { k: 'neg'; e: Expr }
  | { k: 'not'; e: Expr }
  | { k: 'and'; l: Expr; r: Expr }
  | { k: 'or'; l: Expr; r: Expr }
  | { k: 'index'; arr: Expr; idx: Expr }
  | { k: 'len'; arg: Expr };

/** A statement of the algorithm the student dictated. `id` is shared by every view. */
export type Stmt =
  | { id: string; k: 'assign'; name: string; expr: Expr; words: string }
  | { id: string; k: 'return'; expr?: Expr; words: string }
  | { id: string; k: 'if'; cond: Expr; then: Stmt[]; orelse: Stmt[]; words: string }
  | { id: string; k: 'while'; cond: Expr; body: Stmt[]; words: string }
  | { id: string; k: 'raw'; text: string; reason: string };

export interface StudentTest {
  id: string;
  items: number[];
  target: number;
  expect: number; // -1 is "not found" (registered meaning, see README)
  words: string;
}

/** The IR node: the algorithm exactly as the student dictated it. */
export interface AlgorithmPayload {
  kind: 'algorithm';
  title: string; // "binary search"
  name: string; // function name, derived from the title (registered notation transform)
  params: string[];
  headerWords: string; // the student's words for the title and the inputs
  body: Stmt[];
  tests: StudentTest[]; // the student's own tests: check material, never part of the exported answer
  next: number; // id counter
}

export type LineRole = 'header' | 'assign' | 'cond' | 'else' | 'return' | 'raw' | 'pass';

export interface CodeLine {
  n: number; // 1-based line number in the rendered text
  text: string; // exactly the rendered text, indentation included
  stmt?: string; // the statement id every view shares
  role: LineRole;
}

export interface TextPayload {
  kind: 'pseudocode' | 'python';
  lines: CodeLine[];
}

export type SceneKind = 'start' | 'end' | 'process' | 'decision' | 'return' | 'raw';
export interface SceneNode {
  id: string;
  n: number; // box number, in reading order
  kind: SceneKind;
  text: string;
  stmt?: string;
  x: number; // centre
  y: number;
  w: number;
  h: number;
}
export interface SceneEdge {
  from: string;
  to: string;
  label?: 'yes' | 'no';
  points: [number, number][];
}
export interface Scene {
  width: number;
  height: number;
  nodes: SceneNode[];
  edges: SceneEdge[];
}
export interface FlowPayload {
  kind: 'flowchart';
  scene: Scene;
}
export interface RawPayload {
  kind: 'raw';
  text: string;
  reason: string;
}
export type CodePayload = AlgorithmPayload | TextPayload | FlowPayload | RawPayload;

export const TYPES = {
  algorithm: 'code.algorithm',
  pseudocode: 'code.pseudocode',
  python: 'code.python',
  flowchart: 'code.flowchart',
  raw: 'code.raw',
} as const;

export const NAMES = {
  algorithm: ['the algorithm', 'the binary search', 'my algorithm'],
  pseudocode: ['the pseudocode', 'pseudocode', 'the pseudo code'],
  python: ['the python', 'the python code', 'the code', 'python', 'code'],
  flowchart: ['the flowchart', 'the flow chart', 'flowchart', 'the flow diagram'],
  raw: ['the unread text'],
};

export const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
