import { Engine, Result, SubjectModule } from '../core/engine';
import { AirNode, Verdict } from '../core/air/types';
import { AirStore, ChangeSummary, makeNode } from '../core/air/store';
import { can, requireCap } from '../core/air/policy';
import { speak, SpeechLevel } from '../core/math/print';
import { describeFbd, DIR_WORDS, KIND_NAME, ForceClaim, FbdScene } from '../core/physics/fbd';
import { fmt2 } from '../core/physics/graph';
import {
  Doc, EquationsPayload, ForcesPayload, GraphPayload, ParamsPayload, PhysState, Plan, ProsePayload, SetupPayload, TablePayload, PROJECTIONS, TYPES,
  PHYSICS_GROUNDING, applyClaimCommand, compilePhysics, docOf, emptyState, planUpdate, pretty, recompileForMode, stateFromStore, stateOf, validatePhysics,
} from './physics';
import { ORAL_POINTS, ORAL_QUESTION, OralPayload, feedbackText } from './oral';
import { TA, speakTa } from './tamil';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const stripDot = (s: string) => s.replace(/[.?!]+$/, '');
export const VERDICT_WORD: Record<Verdict, string> = { verified: 'Verified', consistent: 'Consistent', unchecked: 'Not checked', conflict: 'Conflict', invalid: 'Invalid' };

export function listWords(xs: string[]): string {
  if (!xs.length) return 'none';
  return xs.length === 1 ? xs[0] : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

export function graphText(p: GraphPayload): string {
  if (!p.plotted) return `The v–t graph is not plotted. ${p.reason ?? ''}`.trim();
  const last = p.points[p.points.length - 1];
  return `The v–t graph: velocity against time, a straight line from v = ${fmt2(p.v0)} m/s at t = 0 s to v = ${fmt2(last.v)} m/s at t = ${last.t} s. Slope a = ${fmt2(p.a!)} m/s².`;
}

function describePhysics(node: AirNode, level: SpeechLevel, store: AirStore | undefined): string {
  const st = store && stateFromStore(store);
  switch (node.type) {
    case TYPES.prose: {
      const p = node.payload as ProsePayload;
      const k = p.sentences.length;
      if (level === 'structural') return `The prose: ${k} sentences, ${p.sentences.filter((s) => s.unread).length} kept as typed.`;
      return `The prose, ${k} sentence${k === 1 ? '' : 's'}. ${p.sentences.map((s) => `Sentence ${s.n}: ${stripDot(s.text)}.`).join(' ')}`;
    }
    case TYPES.equations: {
      const p = node.payload as EquationsPayload;
      return `The equations. ${p.lines.map((l, i) => `Equation ${i + 1}: ${speak(l.expr, level).replace(/,$/, '')}.`).join(' ')}`;
    }
    case TYPES.fbd:
      return describeFbd(node.payload as FbdScene, (st?.forces.forces ?? []) as ForceClaim[]);
    case TYPES.graph:
      return graphText(node.payload as GraphPayload);
    case TYPES.table: {
      const rows = (node.payload as TablePayload).rows;
      if (level === 'brief') return `The variables table, ${rows.length} rows: ${listWords(rows.map((r) => r.sym))}. Say "read the table in detail" for units and values.`;
      const body = rows.map((r) => `${r.sym}: ${r.meaning}; unit ${r.unit}; dimension ${r.dim}${r.value ? `; value ${r.value}` : ''}; from ${r.source}`).join('. ');
      return `The variables table, ${rows.length} rows. ${body}.`;
    }
    case TYPES.setup: {
      const s = node.payload as SetupPayload;
      return `The setup: ${s.body.sentence !== undefined ? `a ${s.body.label}` : 'body not stated'}${s.body.massStated ? ` of mass ${s.body.mass}` : ''}${s.motion ? `, moving ${DIR_WORDS[s.motion.dir as 'down-slope'] ?? 'nowhere: at rest'}` : ''}. Assumptions: ${s.assumptions.map((a) => stripDot(a.text)).join('; ') || 'none'}.`;
    }
    case TYPES.forces: {
      const f = (node.payload as ForcesPayload).forces;
      return `The forces: ${f.map((x) => `${KIND_NAME[x.kind]} ${x.symbol ?? ''}, ${x.dir ? DIR_WORDS[x.dir] : 'no direction stated'}`).join('; ')}.`;
    }
    case TYPES.params:
      return `The parameters: ${(node.payload as ParamsPayload).params.map((p) => `${pretty(p.sym)} = ${p.value}${p.unit === 'deg' ? ' degrees' : p.unit ? ` ${p.unit}` : ''}`).join(', ') || 'none yet'}.`;
    case TYPES.oral: {
      const p = node.payload as OralPayload;
      return p.feedback && p.answer ? `Oral defence. Question: ${p.question} ${feedbackText(p.answer, p.feedback)}` : `Oral defence question: ${p.question}`;
    }
  }
  return node.type;
}

// ------------------------------------------------------------------ Tamil read-back
export function realiseTamil(st: PhysState): string {
  const su = st.setup;
  const out: string[] = [];
  out.push(`${TA.mass} ${su.body.mass} உள்ள ${TA.block}, ${TA.angle} ${su.surface.angleSym} உள்ள ${su.motion?.dir === 'up-slope' ? TA.up : TA.down}.`);
  for (const f of st.forces.forces) {
    const mag = f.magnitude ? speakTa(f.magnitude) : undefined;
    const dir = f.dir === 'up-slope' ? TA.upSlope : f.dir === 'down-slope' ? TA.downSlope : f.dir === 'down' ? TA.vertDown : TA.perp;
    if (f.kind === 'weight') out.push(`${TA.weight} ${mag ?? 'm g'} ${TA.vertDown}.`);
    else if (f.kind === 'friction') out.push(`${TA.friction} ${dir}${mag ? `, ${mag} க்கு ${TA.equals}` : ''}.`);
    else if (f.kind === 'normal') out.push(`${TA.normal} ${f.symbol} ${TA.perp}${mag ? `, ${mag} க்கு ${TA.equals}` : ''}.`);
    else out.push(`${TA.applied} ${f.symbol} ${dir}.`);
  }
  const a = st.equations.lines.find((l) => l.quantity === 'a');
  if (a && a.expr.k === 'eq') out.push(`${TA.accel} ${speakTa(a.expr.rhs)} க்கு ${TA.equals}.`);
  const ps = st.params.params.map((p) => (p.sym === su.surface.angleSym ? `${TA.angle} ${p.value} ${TA.degrees}` : `${p.sym} ${p.value}`));
  if (ps.length) out.push(`${ps.join(', ')}.`);
  return out.join(' ');
}

// ------------------------------------------------------------------ commands
const lastSeq = (store: AirStore) => {
  const all = store.ledger.all();
  return all[all.length - 1]?.seq ?? 0;
};
const noDoc = (): Result => ({ ok: false, say: 'Dictate the problem first.', politeness: 'polite', kind: 'error' });
const nameOf = (store: AirStore, id: string) => store.get(id)?.spoken_names[0] ?? id;

function projectionIds(doc: Doc) {
  return PROJECTIONS.map((k) => doc[k].id);
}

function refreshText(store: AirStore, doc: Doc, plan: Plan): string {
  const proj = projectionIds(doc);
  const re = plan.rederived.filter((id) => proj.includes(id));
  const rc = plan.affected.filter((id) => proj.includes(id) && !re.includes(id));
  return `Re-derived: ${listWords(re.map((id) => nameOf(store, id)))}. Re-checked: ${listWords(rc.map((id) => nameOf(store, id)))}.`;
}

function physicsCommand(t: string, engine: Engine): Result | undefined {
  const store = engine.store;
  let m: RegExpMatchArray | null;

  // ---- the projections are linked: deleting one alone would leave a half document
  if ((m = t.match(/^delete (.+)$/i)) && !/^(everything|all|the whole answer)$/i.test(m[1])) {
    const doc = docOf(store);
    const node = engine.resolve(m[1]);
    if (doc && node && Object.values(doc).some((n) => n.id === node.id)) {
      return { ok: false, say: `${cap(node.spoken_names[0])} is linked to the rest of the explanation, so it is not deleted on its own. Say "delete everything" to remove the explanation.`, politeness: 'polite', kind: 'error' };
    }
  }

  // ---- edits of the claims: add a force, change the angle or μ
  const doc0 = docOf(store);
  const st = doc0 ? stateOf(doc0) : emptyState();
  const edit = applyClaimCommand(t, lastSeq(store), st);
  if (edit && !doc0) return noDoc();
  if (edit && 'refuse' in edit) return { ok: false, say: edit.refuse, politeness: 'polite', kind: 'error' };
  if (edit && doc0) {
    const plan = planUpdate(store, doc0, doc0.prose.payload as ProsePayload, st, 'T0');
    const change = (ch: ChangeSummary): ChangeSummary => ({ ...ch, nodes: plan.changed, refreshed: plan.affected });
    const practice = can(engine.mode, 'consistency_feedback');
    // cascade: the FBD is derived, so it updates; the equations are only flagged
    if (edit.kind === 'force') {
      const ch = store.apply(plan.specs, `add applied force ${edit.symbol}`);
      const k = (store.get(doc0.fbd.id)!.payload as FbdScene).arrows.length;
      let say = `Added applied force ${edit.symbol}, ${DIR_WORDS[edit.dir]}${!practice && !/ at the /i.test(t) ? '' : edit.at === 'centre' ? ', at the centre' : ', at the contact surface'}. The free-body diagram now shows ${k} forces. ${refreshText(store, doc0, plan)}`;
      const c = store.get(doc0.equations.id)!.validation.checks.find((x) => x.checker.startsWith('fbd.vector-sum'));
      if (practice && c?.verdict === 'conflict') say += ` ${c.detail}`;
      return { ok: true, say, politeness: 'polite', kind: 'command', change: change(ch) };
    }
    // a parameter: only the nodes downstream of it refresh
    const ang = edit.sym === st.setup.surface.angleSym;
    const ch = store.apply(plan.specs, `set ${edit.sym} = ${edit.value}`);
    const proj = projectionIds(doc0);
    const refreshed = proj.filter((id) => (practice ? plan.affected : plan.rederived).includes(id));
    const untouched = proj.filter((id) => !refreshed.includes(id) && !plan.changed.includes(id));
    let say = `${ang ? `Angle ${pretty(edit.sym)}` : 'μ'} is now ${edit.value}${ang ? ' degrees' : ''}. Refreshed ${refreshed.length} object${refreshed.length === 1 ? '' : 's'} that depend on it: ${listWords(refreshed.map((id) => nameOf(store, id)))}. Not affected: ${listWords(untouched.map((id) => nameOf(store, id)))}.`;
    const g = store.get(doc0.graph.id)!.validation.checks.find((c) => c.checker === 'graph.slope=a@1');
    if (practice && g) say += ` Graph slope re-checked: ${VERDICT_WORD[g.verdict]}.`;
    return { ok: true, say, politeness: 'polite', kind: 'command', change: change(ch) };
  }

  // ---- oral defence (Experimental, practice only)
  if (/^(?:start (?:the |an )?oral defen[cs]e|oral defen[cs]e|ask me (?:a question|about (?:this|it|that|my answer))|test me|defend my answer)$/i.test(t)) {
    requireCap(engine.mode, 'oral_defence', 'Oral defence');
    const doc = docOf(store);
    if (!doc) return noDoc();
    const st = stateOf(doc);
    const fr = st.forces.forces.find((f) => f.kind === 'friction');
    const usesMu = !!fr && JSON.stringify(st.equations).includes('"mu"');
    if (!usesMu) return { ok: false, say: 'I have no question planned for this answer yet.', politeness: 'polite', kind: 'error' };
    const seq = lastSeq(store);
    const node = makeNode<OralPayload>(
      {
        type: TYPES.oral,
        role: 'tutoring',
        payload: { kind: 'oral', question: ORAL_QUESTION, level: 'explain', expected: ORAL_POINTS.map(({ id, name }) => ({ id, name })) },
        spoken_names: ['the oral defence', 'the question', 'oral defence'],
        derived_from: [doc.equations.id, doc.forces.id],
        source: { utterances: [{ id: seq, span: [0, store.ledger.get(seq)?.text.length ?? 0] }], transform: 'T4' },
        aiTouched: true,
      },
      store,
    );
    const ch = store.apply([{ kind: 'insert', target: node.id, node, transform: 'T4', actor: 'system', label: 'oral defence question' }], 'oral defence question');
    return { ok: true, say: `Oral defence (Experimental, practice only). ${ORAL_QUESTION} Answer in your own words: type or dictate it.`, politeness: 'assertive', kind: 'question', change: ch };
  }

  // ---- Tamil read-back: realise the AIR back into the student's language
  if (/^(?:read(?: it| the answer| everything)?(?: back)? in tamil|tamil read-?back|தமிழில் படி.*)$/i.test(t)) {
    requireCap(engine.mode, 'translation', 'Tamil read-back of the English answer');
    const doc = docOf(store);
    if (!doc) return noDoc();
    return { ok: true, say: realiseTamil(stateOf(doc)), politeness: 'polite', kind: 'command', lang: 'ta-IN' };
  }
  return undefined;
}

/** Only what changed: sentences, the setup, forces, values and equations. The drawings derived from them are named by the engine. */
function physicsDiff(before: AirNode[], after: AirNode[]): { say: string; covers: string[] } {
  const keys = ['prose', 'setup', 'forces', 'params', 'equations'] as const;
  const of = (ns: AirNode[]) => Object.fromEntries(keys.map((k) => [k, ns.find((n) => n.type === TYPES[k])])) as Record<(typeof keys)[number], AirNode | undefined>;
  const [b, a] = [of(before), of(after)];
  if (!b.prose || !a.prose) return { say: '', covers: [] };
  const covers = keys.flatMap((k) => [a[k]!.id, b[k]!.id]);
  const out: string[] = [];
  const [ps, qs] = [(b.prose.payload as ProsePayload).sentences, (a.prose.payload as ProsePayload).sentences];
  for (const s of qs) {
    const o = ps.find((x) => x.n === s.n);
    if (!o) out.push(`Sentence ${s.n} is new: “${stripDot(s.text)}”.`);
    else if (o.text !== s.text) out.push(`Sentence ${s.n} now reads “${stripDot(s.text)}”.`);
  }
  for (const s of ps) if (!qs.some((x) => x.n === s.n)) out.push(`Sentence ${s.n} (“${stripDot(s.text)}”) is gone.`);
  if (JSON.stringify(b.setup!.payload) !== JSON.stringify(a.setup!.payload)) out.push(describePhysics(a.setup!, 'brief', undefined));
  const [pf, qf] = [(b.forces!.payload as ForcesPayload).forces, (a.forces!.payload as ForcesPayload).forces];
  const force = (f: ForcesPayload['forces'][number]) => `${KIND_NAME[f.kind]}${f.symbol ? ` ${f.symbol}` : ''}`;
  const where = (f: ForcesPayload['forces'][number]) => `${f.dir ? DIR_WORDS[f.dir] : 'no direction stated'}${f.magnitude ? `, equal to ${speak(f.magnitude).replace(/,$/, '')}` : ''}`;
  for (const f of qf) {
    const o = pf.find((x) => x.id === f.id);
    if (!o) out.push(`${cap(force(f))} is new: ${where(f)}.`);
    else if (where(o) !== where(f) || force(o) !== force(f) || o.at !== f.at) out.push(`${cap(force(o))} was ${where(o)} and is now ${where(f)}.`);
  }
  for (const f of pf) if (!qf.some((x) => x.id === f.id)) out.push(`${cap(force(f))} is gone.`);
  const val = (p: ParamsPayload['params'][number]) => `${p.value}${p.unit === 'deg' ? ' degrees' : p.unit ? ` ${p.unit}` : ''}`;
  const [pv, qv] = [(b.params!.payload as ParamsPayload).params, (a.params!.payload as ParamsPayload).params];
  for (const p of qv) {
    const o = pv.find((x) => x.sym === p.sym);
    if (!o) out.push(`${pretty(p.sym)} is new: ${val(p)}.`);
    else if (val(o) !== val(p)) out.push(`${pretty(p.sym)} was ${val(o)} and is now ${val(p)}.`);
  }
  for (const p of pv) if (!qv.some((x) => x.sym === p.sym)) out.push(`${pretty(p.sym)} has no value now.`);
  const [pe, qe] = [(b.equations!.payload as EquationsPayload).lines, (a.equations!.payload as EquationsPayload).lines];
  qe.forEach((l, i) => {
    if (!pe[i]) out.push(`Equation ${i + 1} is new: ${speak(l.expr).replace(/,$/, '')}.`);
    else if (JSON.stringify(pe[i].expr) !== JSON.stringify(l.expr)) out.push(`Equation ${i + 1} now reads: ${speak(l.expr).replace(/,$/, '')}.`);
  });
  if (pe.length > qe.length) out.push(`${pe.length - qe.length} equation${pe.length - qe.length === 1 ? ' is' : 's are'} gone.`);
  return { say: out.join(' '), covers };
}

// ------------------------------------------------------------------ read-back after dictation
function restatements(prose: ProsePayload, fresh: number[]): string[] {
  const out: string[] = [];
  for (const s of prose.sentences) {
    for (const n of s.notes ?? []) {
      const m = n.match(/^(.*) restated in sentence (\d+)\.$/);
      if (m && fresh.includes(+m[2])) out.push(`Sentence ${m[2]} restates the ${m[1].charAt(0).toLowerCase()}${m[1].slice(1)} from sentence ${s.n}; your earlier words are kept.`);
    }
  }
  return out;
}

function physicsAfterDictation(change: ChangeSummary, engine: Engine): Result | undefined {
  const store = engine.store;
  const oral = change.nodes.map((id) => store.get(id)).find((n) => n?.type === TYPES.oral);
  if (oral) {
    const p = oral.payload as OralPayload;
    if (p.answer && p.feedback) return { ok: true, say: feedbackText(p.answer, p.feedback), politeness: 'polite', kind: 'answer', change };
  }
  const doc = docOf(store);
  if (!doc) return undefined;
  const prose = doc.prose.payload as ProsePayload;
  const seq = lastSeq(store);
  const fresh = prose.sentences.filter((s) => s.seq === seq);
  const conflict = [doc.fbd, doc.equations, doc.graph, doc.prose].flatMap((n) => n.validation.checks).find((c) => c.verdict === 'conflict');
  if (conflict) return { ok: true, say: conflict.question ? `${conflict.detail} ${conflict.question}` : conflict.detail, politeness: 'assertive', kind: 'question', change };

  const k = fresh.length;
  const first = prose.sentences.length === k;
  const parts: string[] = [];
  parts.push(first ? `Saved ${k} sentence${k === 1 ? '' : 's'} as ${can(engine.mode, 'consistency_feedback') ? '5 linked projections: the prose, equations, free-body diagram, v–t graph and variables table' : 'the prose, equations, free-body diagram and variables table. No graph or value is computed'}.` : `Saved ${k} sentence${k === 1 ? '' : 's'}.`);
  parts.push(...restatements(prose, fresh.map((s) => s.n)));
  if (fresh.some((s) => s.src && s.text !== s.src)) parts.push('Written in English from your Tamil, using the physics glossary (needs teacher review). Say "read back in Tamil" to check it.');
  const unread = fresh.filter((s) => s.unread).map((s) => String(s.n));
  if (unread.length) parts.push(`Sentence ${listWords(unread)} kept as typed (amber) and added to the review queue.`);
  if (can(engine.mode, 'consistency_feedback')) {
    const all = [doc.prose, doc.equations, doc.fbd, doc.graph].flatMap((n) => n.validation.checks);
    const w = (prefix: string) => {
      const c = all.find((x) => x.checker.startsWith(prefix));
      return c ? VERDICT_WORD[c.verdict] : 'not run';
    };
    parts.push(`Checks: units ${w('units.dimensions')}; diagram vs ΣF = ma ${w('fbd.vector-sum')}; graph slope ${w('graph.slope=a')}; prose vs claims ${w('prose.lift-vs-claims')}.`);
  } else parts.push(`Notation checks only in ${engine.mode} mode: no feedback.`);
  return { ok: true, say: parts.join(' '), politeness: 'polite', kind: 'dictation', change };
}

export const physicsModule: SubjectModule = {
  id: 'physics',
  compile: compilePhysics,
  validatorPrefix: ['text.prose', 'physics.', 'diagram.fbd', 'data.graph', 'data.table', 'oral.'],
  validator: validatePhysics,
  describe: describePhysics,
  command: physicsCommand,
  grounding: PHYSICS_GROUNDING,
  onModeChange: recompileForMode,
  afterDictation: physicsAfterDictation,
  diff: physicsDiff,
};
