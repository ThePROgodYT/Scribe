// The SCRIBE engine: input routing (dictation vs command), Speak-to-Edit
// command compiler (blueprint §4.5, §8), clarification answers, read-back.
// Everything here works offline; nothing calls a network service.

import { AirStore, ChangeSummary } from './air/store';
import { AirNode, Mode, OpSpec, PolicyError } from './air/types';
import { can, requireCap } from './air/policy';
import { InputLayer } from './air/ledger';
import { StoreLock } from './air/lock';
import { MathNode, stripIds } from './math/ast';
import { parseMath, ParseError } from './math/parser';
import { equivalent, factorOut } from './math/cas';
import { speak, SpeechLevel, toPlain } from './math/print';
import { GroundingRule } from './air/grounding';
import { answerIndex, applyPartEdit, normaliseCommand, parsePartEdit, refNames, toInt } from './edit';

export type Politeness = 'polite' | 'assertive';

export interface Result {
  ok: boolean;
  say: string; // what is spoken / announced
  politeness: Politeness;
  kind: 'dictation' | 'command' | 'answer' | 'confirm' | 'error' | 'question';
  change?: ChangeSummary;
  code?: string; // RFC 9457-style problem code on errors
  lang?: string; // BCP 47 language for read-back (e.g. 'ta-IN'); default is the TTS setting
}

/** A subject module plugs its compiler, validator and read-back into the engine. */
export interface SubjectModule {
  id: string;
  compile: (text: string, entry: import('./air/ledger').LedgerEntry, store: AirStore) => OpSpec[];
  validatorPrefix: string[];
  validator: import('./air/store').Validator;
  describe: (node: AirNode, level: SpeechLevel, store: AirStore) => string;
  /** read/replace the main maths expression of a node, if it has one */
  getExpr?: (node: AirNode) => MathNode | undefined;
  setExpr?: (node: AirNode, expr: MathNode) => unknown; // returns new payload
  /** subject-specific commands; return undefined if not handled */
  command?: (text: string, engine: Engine) => Result | undefined;
  summary?: (store: AirStore) => string;
  /** exam modes: how each node type is recomputed from the ledger (no rule: refused) */
  grounding?: Record<string, GroundingRule>;
  /** ops that recompile the document under a newly selected mode's rules */
  onModeChange?: (store: AirStore) => OpSpec[];
  /** subject-specific read-back after a dictation was applied; return undefined for the default */
  afterDictation?: (change: ChangeSummary, engine: Engine) => Result | undefined;
}

const VERDICT_WORD: Record<string, string> = {
  verified: 'Verified',
  consistent: 'Consistent',
  unchecked: 'Not checked',
  conflict: 'Conflict',
  invalid: 'Invalid',
};

/** Commands that only read, so they stay available when an exam's input is closed. */
export const isReadOnlyCommand = (t: string): boolean => /^(read( .*)?|where am i|status|what'?s left to review|what is left to review|review)$/i.test(normaliseCommand(t));

export class Engine {
  store = new AirStore('practice');
  pendingConfirm?: { say: string; run: () => Result };
  private subject?: SubjectModule;

  setSubject(m: SubjectModule) {
    this.store.requireUnlocked('Changing the subject');
    this.subject = m;
    for (const p of m.validatorPrefix) this.store.registerValidator(p, m.validator);
    for (const [type, rule] of Object.entries(m.grounding ?? {})) this.store.registerGrounding(type, rule);
  }

  /** Lock this engine to an exam session (air/lock.ts). The store and subject can no longer be swapped. */
  lock(lock: StoreLock) {
    this.store.attachLock(lock);
    for (const k of ['store', 'subject'] as const) Object.defineProperty(this, k, { value: this[k], writable: false, configurable: false, enumerable: true });
  }

  /** Runs a user action, or refuses it (keeping the words) when an exam's input is closed. */
  private guarded(text: string, meta: { channel: 'dictation' | 'command' | 'answer'; layer?: InputLayer; source?: string }, run: () => Result): Result {
    const why = this.store.closedReason();
    if (!why) return this.store.admit(run);
    this.store.refuseWords({ text, ...meta });
    return {
      ok: false,
      say: `${why} Your words were kept in the session record as a refused attempt. They are not part of your answer.`,
      politeness: 'assertive',
      kind: 'error',
      code: 'session_closed',
    };
  }

  get mode(): Mode {
    return this.store.mode;
  }

  setMode(mode: Mode): Result {
    const changed = mode !== this.store.mode;
    try {
      this.store.setMode(mode);
    } catch (e) {
      if (!(e instanceof PolicyError)) throw e;
      return this.fail(e);
    }
    if (changed) {
      const specs = this.subject?.onModeChange?.(this.store) ?? [];
      // best effort: whatever cannot be recompiled stays withheld (store.withheld)
      if (specs.length) {
        try {
          this.store.apply(specs, 'recompile for mode', { skipUndo: true });
        } catch (e) {
          if (!(e instanceof PolicyError)) throw e;
        }
      }
    }
    const say =
      mode === 'practice'
        ? 'Practice mode. Checking and questions are on.'
        : `${mode === 'scribe' ? 'Scribe' : 'Assessment'} mode. Notation checks only. No feedback, no tutoring, nothing is submitted automatically.`;
    return { ok: true, say, politeness: 'polite', kind: 'command' };
  }

  // ------------------------------------------------------------------ input routing
  /** Route one chunk of text. `asCommand` = the Dictate/Command toggle. */
  handle(text: string, opts: { asCommand?: boolean; layer?: InputLayer; source?: string } = {}): Result {
    const trimmed = text.trim();
    if (!trimmed) return { ok: false, say: 'Nothing to add.', politeness: 'polite', kind: 'error' };
    const prefixed = /^scribe[,:]?\s+/i.test(trimmed);
    const body = trimmed.replace(/^scribe[,:]?\s+/i, '');
    const isCommand = !!opts.asCommand || prefixed;
    if (isCommand && isReadOnlyCommand(body) && this.store.closedReason()) return this.commandNow(body);
    return this.guarded(text, { channel: isCommand ? 'command' : 'dictation', layer: opts.layer, source: opts.source }, () => this.route(trimmed, body, isCommand, opts));
  }

  private route(trimmed: string, body: string, isCommand: boolean, opts: { layer?: InputLayer; source?: string }): Result {
    const pendingQ = this.pendingQuestionNode();
    const isAnswer = /^(the )?(first|second|one|two|1|2|option (one|two|1|2))\b/i.test(body);

    if (this.pendingConfirm && /^(yes|confirm|okay|ok)\b/i.test(body)) {
      this.store.ledger.append(body, { kind: 'answer', layer: opts.layer, source: opts.source });
      const c = this.pendingConfirm;
      this.pendingConfirm = undefined;
      return c.run();
    }
    if (this.pendingConfirm && /^(no|cancel)\b/i.test(body)) {
      this.pendingConfirm = undefined;
      return { ok: true, say: 'Cancelled. Nothing was deleted.', politeness: 'polite', kind: 'command' };
    }
    if (pendingQ && isAnswer) {
      const entry = this.store.ledger.append(body, { kind: 'answer', layer: opts.layer, source: opts.source });
      return this.answer(pendingQ, body, entry.seq);
    }
    if (isCommand) {
      this.store.ledger.append(body, { kind: 'command', layer: opts.layer, source: opts.source });
      return this.command(body);
    }
    return this.dictate(trimmed, opts.layer, opts.source);
  }

  dictate(text: string, layer: InputLayer = 'L1', source = 'keyboard text'): Result {
    return this.guarded(text, { channel: 'dictation', layer, source }, () => this.dictateNow(text, layer, source));
  }

  private dictateNow(text: string, layer: InputLayer, source: string): Result {
    if (!this.subject) return { ok: false, say: 'Choose a demo first.', politeness: 'polite', kind: 'error' };
    const entry = this.store.ledger.append(text, { kind: 'dictation', layer, source });
    try {
      const specs = this.subject.compile(text, entry, this.store);
      if (!specs.length) return { ok: true, say: 'Saved to the transcript. Nothing new to format.', politeness: 'polite', kind: 'dictation' };
      const change = this.store.apply(specs, 'dictation');
      const custom = this.subject.afterDictation?.(change, this);
      if (custom) return custom;
      const q = this.pendingQuestionNode();
      if (q) {
        const question = q.validation.checks.find((c) => c.question)?.question ?? 'Which did you mean?';
        return { ok: true, say: question, politeness: 'assertive', kind: 'question', change };
      }
      return { ok: true, say: this.savedSummary(change), politeness: 'polite', kind: 'dictation', change };
    } catch (e) {
      return this.fail(e);
    }
  }

  private savedSummary(change: ChangeSummary): string {
    const nodes = change.nodes.map((id) => this.store.get(id)!).filter(Boolean);
    const counts: Record<string, number> = {};
    for (const n of nodes) counts[n.validation.status] = (counts[n.validation.status] ?? 0) + 1;
    const review = this.reviewQueue().length;
    const parts = Object.entries(counts).map(([k, v]) => `${v} ${VERDICT_WORD[k].toLowerCase()}`);
    const extra = this.subject?.summary?.(this.store);
    return `Saved. ${nodes.length} object${nodes.length === 1 ? '' : 's'}: ${parts.join(', ')}.${review ? ` ${review} item${review === 1 ? '' : 's'} to review.` : ''}${extra ? ` ${extra}` : ''}`;
  }

  fail(e: unknown): Result {
    if (e instanceof PolicyError) return { ok: false, say: e.message, politeness: 'assertive', kind: 'error', code: e.code };
    if (e instanceof ParseError) return { ok: false, say: `I couldn't read that: ${e.message}.`, politeness: 'assertive', kind: 'error', code: 'unparseable' };
    return { ok: false, say: (e as Error).message ?? 'Something went wrong.', politeness: 'assertive', kind: 'error' };
  }

  // ------------------------------------------------------------------ queries
  pendingQuestionNode(): AirNode | undefined {
    return this.store.all().find((n) => n.validation.checks.some((c) => c.question && c.checker.startsWith('ambiguity')));
  }

  reviewQueue(): AirNode[] {
    return this.store.all().filter((n) => n.amber || n.validation.status === 'conflict' || n.validation.checks.some((c) => c.question));
  }

  /** Resolve "step 3", "the final answer", "it", "equation 1", "the problem". */
  resolve(ref: string | undefined): AirNode | undefined {
    const nodes = this.store.all();
    const names = refNames(ref);
    if (!names) return this.store.lastTouched ? this.store.get(this.store.lastTouched) : nodes[nodes.length - 1];
    return nodes.find((n) => names.some((x) => n.spoken_names.includes(x)));
  }

  describe(node: AirNode, level: SpeechLevel = 'brief', withVerdict = true): string {
    if (this.store.withheld(node.id)) return `${cap(node.spoken_names[0] ?? 'This object')} is withheld in ${this.mode} mode, because it does not map to your own words.`;
    const base = this.subject?.describe(node, level, this.store) ?? node.type;
    if (!withVerdict) return base;
    const v = node.validation;
    const conflict = v.checks.find((c) => c.verdict === 'conflict');
    if (conflict) return `${base} Conflict: ${conflict.detail}`;
    return `${base} ${VERDICT_WORD[v.status]}.`;
  }

  // ------------------------------------------------------------------ answers to clarification
  answer(node: AirNode, text: string, seq: number): Result {
    return this.guarded(text, { channel: 'answer' }, () => this.answerNow(node, text, seq));
  }

  private answerNow(node: AirNode, text: string, seq: number): Result {
    const p = node.payload as { pending?: { readings: { ast: MathNode; label: string }[] } };
    if (!p.pending) return { ok: false, say: 'There is no open question.', politeness: 'polite', kind: 'error' };
    const chosen = p.pending.readings[answerIndex(text)];
    const next = { ...(node.payload as object), expr: chosen.ast, pending: undefined };
    // the answer itself becomes a source of this node (grounding), via an op
    const source = { ...node.source, utterances: [...node.source.utterances, { id: seq, span: [0, text.length] as [number, number] }] };
    const change = this.store.apply(
      [
        { kind: 'replace_subtree', target: node.id, after: next, transform: 'T0', actor: 'student', label: `clarified: ${chosen.label}` },
        { kind: 'set_attr', target: node.id, attr: 'source', after: source, transform: 'T0', actor: 'student', label: 'record answer as source' },
      ],
      `clarified: ${chosen.label}`,
    );
    const n = this.store.get(node.id)!;
    return { ok: true, say: `Got it: ${chosen.label}. ${this.describe(n)}`, politeness: 'polite', kind: 'answer', change };
  }

  /** A voice edit makes the command itself a source of the node, so the edit can be replayed. */
  private citeCommand(node: AirNode): OpSpec {
    const all = this.store.ledger.all();
    const e = all[all.length - 1];
    const source = { ...node.source, utterances: [...node.source.utterances, { id: e.seq, span: [0, e.text.length] as [number, number] }] };
    return { kind: 'set_attr', target: node.id, attr: 'source', after: source, transform: 'T0', actor: 'student', label: 'record command as source' };
  }

  // ------------------------------------------------------------------ commands
  /** `text` must already be the last ledger entry (handle() appends it). */
  command(text: string): Result {
    if (isReadOnlyCommand(text) && this.store.closedReason()) return this.commandNow(text);
    return this.guarded(text, { channel: 'command' }, () => this.commandNow(text));
  }

  private commandNow(text: string): Result {
    const t = normaliseCommand(text);
    try {
      const sub = this.subject?.command?.(t, this);
      if (sub) return sub;

      let m: RegExpMatchArray | null;
      // ---- undo / redo
      if ((m = t.match(/^undo(?: the last (\w+)(?: changes?| edits?| actions?)?)?$/i))) {
        const n = m[1] ? toInt(m[1]) : 1;
        if (!this.store.canUndo()) return { ok: false, say: 'Nothing to undo.', politeness: 'polite', kind: 'error' };
        const ch = this.store.undo(Number.isFinite(n) ? n : 1)!;
        return { ok: true, say: `Undone. ${this.readChange(ch)}`, politeness: 'polite', kind: 'command', change: ch };
      }
      if ((m = t.match(/^redo(?: the last (\w+))?$/i))) {
        if (!this.store.canRedo()) return { ok: false, say: 'Nothing to redo.', politeness: 'polite', kind: 'error' };
        const ch = this.store.redo(m[1] ? toInt(m[1]) : 1)!;
        return { ok: true, say: `Redone. ${this.readChange(ch)}`, politeness: 'polite', kind: 'command', change: ch };
      }
      // ---- where am I / status
      if (/^where am i$/i.test(t)) return { ok: true, say: this.whereAmI(), politeness: 'polite', kind: 'command' };
      if (/^(status|what'?s left to review|what is left to review|review)$/i.test(t)) {
        const q = this.reviewQueue();
        return { ok: true, say: q.length ? `${q.length} item${q.length === 1 ? '' : 's'} to review: ${q.map((n) => n.spoken_names[0]).join(', ')}.` : 'Nothing to review.', politeness: 'polite', kind: 'command' };
      }
      // ---- read
      if ((m = t.match(/^read(?: back)?(?: (.+?))?(?: (slowly|in detail|detailed|structurally|structure|briefly))?$/i))) {
        const level: SpeechLevel = !m[2] ? 'brief' : /detail|slow/i.test(m[2]) ? 'detailed' : /struct/i.test(m[2]) ? 'structural' : 'brief';
        const what = (m[1] ?? '').trim();
        if (/^what changed$/i.test(what)) {
          return { ok: true, say: this.store.lastChange ? this.readChange(this.store.lastChange) : 'Nothing has changed yet.', politeness: 'polite', kind: 'command' };
        }
        if (!what || /^(everything|all|my answer|the answer|the whole answer|the document)$/i.test(what)) {
          const nodes = this.store.all().filter((n) => n.parent === null);
          if (!nodes.length) return { ok: true, say: 'The document is empty.', politeness: 'polite', kind: 'command' };
          return { ok: true, say: nodes.map((n) => this.describe(n, level)).join(' '), politeness: 'polite', kind: 'command' };
        }
        const node = this.resolve(what);
        if (!node) return { ok: false, say: `I can't find ${what}.`, politeness: 'polite', kind: 'error', code: 'ambiguous_reference' };
        this.store.lastTouched = node.id;
        return { ok: true, say: this.describe(node, level), politeness: 'polite', kind: 'command' };
      }
      // ---- check / explain (practice only)
      if (/^(check my answer|check|why is this flagged|explain)$/i.test(t)) {
        requireCap(this.mode, 'consistency_feedback', 'Checking your answer');
        const flagged = this.store.all().filter((n) => n.validation.status === 'conflict' || n.validation.status === 'invalid');
        if (!flagged.length) {
          const verified = this.store.all().filter((n) => n.validation.status === 'verified').length;
          return { ok: true, say: `No conflicts found. ${verified} object${verified === 1 ? ' is' : 's are'} verified by a deterministic checker.`, politeness: 'polite', kind: 'command' };
        }
        return { ok: true, say: flagged.map((n) => this.describe(n)).join(' '), politeness: 'assertive', kind: 'command' };
      }
      // ---- change the denominator / numerator / exponent of X to Y
      const edit = parsePartEdit(t);
      if (edit) {
        const node = this.resolve(edit.ref);
        if (!node) return { ok: false, say: 'Which object do you mean?', politeness: 'assertive', kind: 'error', code: 'ambiguous_reference' };
        const expr = this.subject?.getExpr?.(node);
        if (!expr) return { ok: false, say: `${node.spoken_names[0]} has no expression to edit.`, politeness: 'polite', kind: 'error' };
        const role = edit.role;
        const done = applyPartEdit(expr, edit);
        if (!done) return { ok: false, say: `${node.spoken_names[0]} has no ${role}.`, politeness: 'polite', kind: 'error', code: 'ambiguous_reference' };
        const { next, replacement } = done;
        const change = this.store.apply(
          [
            { kind: 'replace_subtree', target: node.id, path: done.subId, after: this.subject!.setExpr!(node, next), transform: 'T0', actor: 'student', label: `${role} of ${node.spoken_names[0]} → ${toPlain(replacement)}` },
            this.citeCommand(node),
          ],
          `change ${role}`,
        );
        const n = this.store.get(node.id)!;
        return { ok: true, say: `${cap(node.spoken_names[0])}: ${role} is now ${speak(replacement)}. ${this.describe(n)}`, politeness: 'polite', kind: 'command', change };
      }
      // ---- take X common / factor out X  (machine algebra: practice only)
      if ((m = t.match(/^(?:in (.+?),?\s+)?(?:take (.+?) common|factor out (.+?))(?: in (.+))?$/i))) {
        requireCap(this.mode, 'algebra_rewrite', 'Rewriting algebra for you');
        const node = this.resolve(m[1] ?? m[4] ?? 'the final answer');
        if (!node) return { ok: false, say: 'Which object do you mean?', politeness: 'assertive', kind: 'error', code: 'ambiguous_reference' };
        const expr = this.subject?.getExpr?.(node);
        if (!expr) return { ok: false, say: `${node.spoken_names[0]} has no expression.`, politeness: 'polite', kind: 'error' };
        const factor = stripIds(parseMath(m[2] ?? m[3]));
        const next = factorOut(stripIds(expr), factor);
        if (!next) return { ok: false, say: `${toPlain(factor)} is not a common factor of ${node.spoken_names[0]}.`, politeness: 'polite', kind: 'error' };
        const eqv = equivalent(stripIds(expr), next);
        if (eqv.verdict === 'conflict') return { ok: false, say: 'That rewrite would change the value, so I did not apply it.', politeness: 'assertive', kind: 'error' };
        const change = this.store.apply(
          [
            { kind: 'replace_subtree', target: node.id, after: this.subject!.setExpr!(node, next), transform: 'T1', actor: 'student', label: `take ${toPlain(factor)} common` },
            this.citeCommand(node),
          ],
          `take ${toPlain(factor)} common`,
        );
        const word = eqv.verdict === 'verified' ? 'Verified equivalent' : 'Equivalent at every probed point (numeric, not a proof)';
        return { ok: true, say: `${cap(node.spoken_names[0])} is now ${speak(next)}. ${word} to what you had.`, politeness: 'polite', kind: 'command', change };
      }
      // ---- delete
      if ((m = t.match(/^delete (.+)$/i))) {
        const what = m[1];
        const targets = /^(everything|all|the whole answer)$/i.test(what) ? this.store.all() : [this.resolve(what)].filter(Boolean) as AirNode[];
        if (!targets.length) return { ok: false, say: `I can't find ${what}.`, politeness: 'polite', kind: 'error', code: 'ambiguous_reference' };
        const run = (): Result => {
          const specs: OpSpec[] = targets.map((n) => ({ kind: 'delete', target: n.id, transform: 'T0', actor: 'student', label: `delete ${n.spoken_names[0]}` }));
          const change = this.store.apply(specs, `delete ${what}`);
          return { ok: true, say: `Deleted ${targets.length} object${targets.length === 1 ? '' : 's'}. Say undo to bring ${targets.length === 1 ? 'it' : 'them'} back.`, politeness: 'polite', kind: 'command', change };
        };
        if (targets.length > 1) {
          this.pendingConfirm = { say: `This deletes ${targets.length} objects. Say yes to confirm.`, run };
          return { ok: true, say: this.pendingConfirm.say, politeness: 'assertive', kind: 'confirm' };
        }
        return run();
      }
      return { ok: false, say: `I didn't understand the command "${t}". Try "read step 2", "undo", or "where am I".`, politeness: 'polite', kind: 'error' };
    } catch (e) {
      return this.fail(e);
    }
  }

  readChange(ch: ChangeSummary): string {
    const changed = ch.nodes.map((id) => this.store.get(id)).filter(Boolean) as AirNode[];
    const parts = changed.map((n) => `${cap(n.spoken_names[0] ?? n.type)} now reads: ${this.describe(n)}`);
    if (!changed.length) return 'The change removed those objects.';
    const refreshed = ch.refreshed.length ? ` Also re-checked ${ch.refreshed.length} dependent object${ch.refreshed.length === 1 ? '' : 's'}.` : '';
    return parts.join(' ') + refreshed;
  }

  whereAmI(): string {
    const n = this.store.lastTouched ? this.store.get(this.store.lastTouched) : undefined;
    const q = this.reviewQueue().length;
    const mode = this.mode;
    return `${cap(mode)} mode. ${n ? `You are on ${n.spoken_names[0]}.` : 'The document is empty.'} ${this.store.all().length} objects. ${q ? `${q} to review.` : 'Nothing to review.'}`;
  }
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export { can };
