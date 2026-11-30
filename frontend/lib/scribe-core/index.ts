// The tested SCRIBE core (web/src/core), bundled for the browser by scripts/build-scribe-core.mjs.
// This file only gives the generated bundle its types. It adds no behaviour.
import * as raw from "./core.generated.js"
import type { MathNode, MathNode as Ast } from "../../../web/src/core/math/ast"
import type { AmbiguityResult } from "../../../web/src/core/math/ambiguity"
import type { EquivResult } from "../../../web/src/core/math/cas"
import type { SpeechLevel } from "../../../web/src/core/math/print"
import type { Dim, DimCheck } from "../../../web/src/core/physics/units"
import type { PartEdit } from "../../../web/src/core/edit"

export type { MathNode, Ast, AmbiguityResult, EquivResult, SpeechLevel, Dim, DimCheck, PartEdit }

export const parseMath = raw.parseMath as (text: string) => MathNode
export const ParseError = raw.ParseError as new (message: string, unknown?: string[]) => Error & { unknown: string[] }
export const analyse = raw.analyse as (text: string) => AmbiguityResult
export const toLatex = raw.toLatex as (n: MathNode) => string
export const toPlain = raw.toPlain as (n: MathNode) => string
export const toText = raw.toText as (n: MathNode) => string
export const speak = raw.speak as (n: MathNode, level?: SpeechLevel) => string
export const numericallyEqual = raw.numericallyEqual as (a: MathNode, b: MathNode, points?: number, seed?: number) => boolean
export const equivalent = raw.equivalent as (a: MathNode, b: MathNode, budgetMs?: number) => EquivResult
export const evaluate = raw.evaluate as (n: MathNode, env: Record<string, number>) => number
export const stripIds = raw.stripIds as (n: MathNode) => MathNode
export const assignIds = raw.assignIds as (n: MathNode, prefix?: string) => MathNode
export const equalAst = raw.equalAst as (a: MathNode, b: MathNode) => boolean
export const checkDimensions = raw.checkDimensions as (e: MathNode, env: Record<string, Dim>) => DimCheck
export const dimOf = raw.dimOf as (n: MathNode, env: Record<string, Dim>) => Dim
export const formatUnit = raw.formatUnit as (d: Dim) => string
export const formatDim = raw.formatDim as (d: Dim) => string
export const FORCE = raw.FORCE as Dim
export const MASS = raw.MASS as Dim
export const ACCEL = raw.ACCEL as Dim
export const parsePartEdit = raw.parsePartEdit as (t: string) => PartEdit | undefined
export const applyPartEdit = raw.applyPartEdit as (expr: MathNode, e: PartEdit) => { next: MathNode; replacement: MathNode; subId: string } | { parts: MathNode[] } | undefined
export const parseUndo = raw.parseUndo as (t: string) => { redo: boolean; count: number } | undefined
export const normaliseCommand = raw.normaliseCommand as (t: string) => string
export const mapChildren = raw.mapChildren as (n: MathNode, f: (c: MathNode) => MathNode) => MathNode
export const add = raw.add as (...xs: MathNode[]) => MathNode
export const mul = raw.mul as (...xs: MathNode[]) => MathNode
export const div = raw.div as (n: MathNode, d: MathNode) => MathNode
export const neg = raw.neg as (a: MathNode) => MathNode
export const num = raw.num as (v: number) => MathNode
export const sym = raw.sym as (name: string) => MathNode
export const eq = raw.eq as (lhs: MathNode, rhs: MathNode) => MathNode
export const freeSymbols = raw.freeSymbols as (n: MathNode) => Set<string>
