import { Engine, Result, SubjectModule } from '../core/engine';
import { AirNode } from '../core/air/types';
import { AirStore, ChangeSummary } from '../core/air/store';
import { can, requireCap } from '../core/air/policy';
import { SpeechLevel } from '../core/math/print';
import { VERDICT_WORD, listWords } from './physicsModule';
import {
  MUSIC_GROUNDING, PLAYBACK_LABEL, RAGAS, TALAS, TYPES, GridPayload, MusicEdit, PiecePayload, RawPayload, StaffPayload,
  applyMusicCommand, compileMusic, describeGrid, describeStaff, docOf, longName, planUpdate, ratNum, ratStr, spokenSwara, totalOf, validateMusic, westernOf,
} from './music';
import { exportSummary } from './musicExport';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const spokenAcc = (label: string) => label.replace('♯', ' sharp').replace('♭', ' flat');

function describePiece(p: PiecePayload, level: SpeechLevel): string {
  const raga = RAGAS[p.raga].name;
  const tala = TALAS[p.tala];
  const avartanas = Math.max(1, Math.ceil(ratNum(totalOf(p.events)) / tala.aksharas));
  const head = `${p.title}, ${raga}, ${tala.name} tala, ${p.events.length} swara${p.events.length === 1 ? '' : 's'} in ${avartanas} avartana${avartanas === 1 ? '' : 's'}.`;
  if (level === 'structural') return `The piece: ${head}`;
  const words = p.events.map((e) => `${spokenSwara(e)}${level === 'detailed' && e.dur[0] !== e.dur[1] ? ` held ${ratStr(e.dur)} aksharas` : ''}`);
  return `The piece: ${head} ${words.join(', ')}.`;
}

function describeMusic(node: AirNode, level: SpeechLevel, _store: AirStore): string {
  switch (node.type) {
    case TYPES.piece:
      return describePiece(node.payload as PiecePayload, level);
    case TYPES.grid:
      return `The swara grid. ${describeGrid(node.payload as GridPayload, level)}`;
    case TYPES.staff:
      return `The staff. ${describeStaff(node.payload as StaffPayload, level)}`;
    case TYPES.raw: {
      const p = node.payload as RawPayload;
      return `The unread text: kept exactly as typed, "${p.text}". ${p.reason}.`;
    }
  }
  return node.type;
}

// ------------------------------------------------------------------ commands
const lastEntry = (store: AirStore) => {
  const all = store.ledger.all();
  return all[all.length - 1];
};
const noDoc = (): Result => ({ ok: false, say: 'Dictate the piece first.', politeness: 'polite', kind: 'error' });
const nameOf = (store: AirStore, id: string) => store.get(id)?.spoken_names[0] ?? id;

/** What the raga check says about the piece, ready to read out in practice mode. */
function ragaSpeech(store: AirStore, id: string): { say: string; question: boolean } | undefined {
  const c = store.get(id)?.validation.checks.find((x) => x.checker.startsWith('music.raga') && x.verdict === 'conflict');
  return c ? { say: `${c.detail} ${c.question ?? ''}`.trim(), question: true } : undefined;
}

function editSpeech(edit: Exclude<MusicEdit, { refuse: string; code?: string }>, store: AirStore, practice: boolean, mode: string, change: ChangeSummary, doc: NonNullable<ReturnType<typeof docOf>>): Result {
  const id = doc.piece.id;
  const refreshed = change.refreshed.length ? `Re-derived: ${listWords(change.refreshed.map((x) => nameOf(store, x)))}.` : '';
  if (edit.kind === 'keep') {
    const e = edit.piece.events[edit.index - 1];
    const say = `Swara ${edit.index} (${e.sw}) is kept as an anya swara, as you said. The raga check now reads ${VERDICT_WORD[store.get(id)!.validation.status]}: that is your decision, not a finding that ${e.sw} belongs to ${RAGAS[edit.piece.raga].name}.`;
    return { ok: true, say, politeness: 'polite', kind: 'command', change };
  }
  const ev = edit.piece.events[edit.index - 1];
  const was = `${edit.from} (${longName(edit.from)}, ${westernOf({ sw: edit.from, oct: ev.oct }).label})`;
  const now = `${edit.to} (${longName(edit.to)}, ${westernOf(ev).label})`;
  let say = `Swara ${edit.index} was ${was} and is now ${now}.`;
  if (edit.via === 'pitch') say += ` "${edit.heard}" is ${edit.to} with Sa as C.${edit.alias ? ` The same pitch is also written ${edit.alias}.` : ''}`;
  say += ` The swara grid and the staff both follow this one event. ${refreshed}`;
  if (!practice) return { ok: true, say: `${say} Notation checks only in ${mode} mode: no feedback.`, politeness: 'polite', kind: 'command', change };
  const warn = ragaSpeech(store, id);
  if (warn) return { ok: true, say: `${say} ${warn.say}`, politeness: 'assertive', kind: 'question', change };
  const meter = store.get(doc.grid.id)!.validation.checks[0];
  return { ok: true, say: `${say} Raga membership: ${VERDICT_WORD[store.get(id)!.validation.status]}. Meter: ${VERDICT_WORD[meter.verdict]}.`, politeness: 'polite', kind: 'command', change };
}

function musicCommand(t: string, engine: Engine): Result | undefined {
  const store = engine.store;
  const doc = docOf(store);
  let m: RegExpMatchArray | null;

  // the piece, grid and staff are linked: deleting one alone would leave a half document
  if ((m = t.match(/^delete (.+)$/i)) && !/^(everything|all|the whole answer)$/i.test(m[1])) {
    const node = engine.resolve(m[1]);
    if (doc && node && [doc.piece.id, doc.grid.id, doc.staff.id].includes(node.id)) {
      return { ok: false, say: `${cap(node.spoken_names[0])} is linked to the rest of the piece, so it is not deleted on its own. Say "delete everything" to remove the piece.`, politeness: 'polite', kind: 'error' };
    }
  }

  // ---- voice edits of the swaras: by swara name or by Western note name, same event either way
  // (whether a swara can be kept as anya depends on the raga check, so the answer would be a hint in an exam)
  if (/^keep\b.*\banya\b/i.test(t)) requireCap(engine.mode, 'consistency_feedback', 'Answering the raga check');
  const edit = applyMusicCommand(t, doc?.piece.payload);
  if (edit) {
    if ('refuse' in edit) return { ok: false, say: edit.refuse, politeness: 'polite', kind: 'error', code: edit.code };
    const entry = lastEntry(store);
    const label = edit.kind === 'keep' ? `keep swara ${edit.index} as anya` : `swara ${edit.index} to ${edit.to}`;
    const plan = planUpdate(doc!, edit.piece, { id: entry.seq, span: [0, entry.text.length] }, label, edit.kind === 'swara' && edit.via === 'pitch' ? 'T1' : 'T0');
    const change = store.apply(plan.specs, label);
    return editSpeech(edit, store, can(engine.mode, 'consistency_feedback'), engine.mode, { ...change, nodes: plan.changed, refreshed: plan.rederived }, doc!);
  }

  // ---- exports (the file itself is made by the UI from the same piece)
  if ((m = t.match(/^export(?: (?:it|this|the piece|the passage))?(?: as)? (music ?xml|midi)$/i))) {
    if (!doc) return noDoc();
    const s = exportSummary(doc.piece.payload);
    const xml = /xml/i.test(m[1]);
    return { ok: true, say: `${xml ? 'MusicXML 4.0' : 'MIDI'} is ready: ${s.notes} notes${xml ? ` in ${s.bars} bars` : ''}, Sa as C, no gamakas. Use the Export ${xml ? 'MusicXML' : 'MIDI'} button to download the file.`, politeness: 'polite', kind: 'command' };
  }

  // ---- playback (the sound itself is made by the UI with WebAudio)
  if (/^(?:play|play (?:the |this )?(?:piece|passage|notation|it|this)|start playback)$/i.test(t)) {
    if (!doc) return noDoc();
    return { ok: true, say: `Playing ${doc.piece.payload.events.length} notes as ${PLAYBACK_LABEL}. Say stop to stop.`, politeness: 'polite', kind: 'command' };
  }
  if (/^(?:stop|stop playing|stop playback)$/i.test(t)) return { ok: true, say: 'Stopped.', politeness: 'polite', kind: 'command' };
  return undefined;
}

/** Only what changed, swara by swara. */
function musicDiff(before: AirNode[], after: AirNode[]): { say: string; covers: string[] } {
  const of = (ns: AirNode[]) => ns.find((n) => n.type === TYPES.piece);
  const [b, a] = [of(before), of(after)];
  const covers = [b?.id, a?.id].filter(Boolean) as string[];
  if (!b || !a) return { say: a ? `${cap(describePiece(a.payload as PiecePayload, 'structural'))}` : b ? 'The piece is gone.' : '', covers };
  const [p, q] = [b.payload as PiecePayload, a.payload as PiecePayload];
  const name = (e: PiecePayload['events'][number]) => `${e.sw} (${longName(e.sw)}, ${westernOf(e).label})`;
  const out: string[] = [];
  q.events.forEach((e, i) => {
    const o = p.events[i];
    if (o && (o.sw !== e.sw || o.oct !== e.oct)) out.push(`Swara ${i + 1} was ${name(o)} and is now ${name(e)}.`);
    if (o && ratStr(o.dur) !== ratStr(e.dur)) out.push(`Swara ${i + 1} was held ${ratStr(o.dur)} and is now held ${ratStr(e.dur)} aksharas.`);
    if (p.keep.includes(e.id) !== q.keep.includes(e.id)) out.push(`Swara ${i + 1} is ${q.keep.includes(e.id) ? 'now kept' : 'no longer kept'} as an anya swara.`);
  });
  const more = q.events.length - p.events.length;
  if (more > 0) out.push(`${more} swara${more === 1 ? ' is' : 's are'} new: ${q.events.slice(p.events.length).map((e) => spokenSwara(e)).join(', ')}.`);
  if (more < 0) out.push(`${-more} swara${more === -1 ? ' is' : 's are'} gone: ${p.events.slice(q.events.length).map((e) => spokenSwara(e)).join(', ')}.`);
  if (p.title !== q.title || p.raga !== q.raga || p.tala !== q.tala) out.push(describePiece(q, 'structural'));
  return { say: out.join(' '), covers };
}

// ------------------------------------------------------------------ read-back after dictation
function musicAfterDictation(change: ChangeSummary, engine: Engine): Result | undefined {
  const store = engine.store;
  const raw = change.nodes.map((id) => store.get(id)).find((n) => n?.type === TYPES.raw);
  if (raw) {
    const p = raw.payload as RawPayload;
    return { ok: true, say: `I could not read that: ${p.reason}. Your words are kept exactly as typed (amber) and added to the review queue. Nothing was guessed.`, politeness: 'polite', kind: 'dictation', change };
  }
  const doc = docOf(store);
  if (!doc) return undefined;
  const p = doc.piece.payload;
  const tala = TALAS[p.tala];
  const avartanas = doc.grid.payload.avartanas.length;
  const head = `Saved ${p.events.length} swaras in ${RAGAS[p.raga].name}, ${tala.name} tala (${tala.aksharas} aksharas, ${tala.angas.join(' + ')}): the swara grid and the Western staff with Sa as C are linked projections of one set of events.`;
  if (!can(engine.mode, 'consistency_feedback')) return { ok: true, say: `${head} Notation checks only in ${engine.mode} mode: no feedback.`, politeness: 'polite', kind: 'dictation', change };
  const bad = [doc.grid, doc.piece].flatMap((n) => n.validation.checks).find((c) => c.verdict === 'conflict');
  if (bad) return { ok: true, say: `${head} ${bad.detail} ${bad.question ?? ''}`.trim(), politeness: 'assertive', kind: 'question', change };
  const word = (n: AirNode, prefix: string) => {
    const c = n.validation.checks.find((x) => x.checker.startsWith(prefix));
    return c ? VERDICT_WORD[c.verdict] : 'not run';
  };
  return {
    ok: true,
    say: `${head} ${avartanas} avartana${avartanas === 1 ? '' : 's'}. Checks: meter ${word(doc.grid, 'music.meter')}; raga membership ${word(doc.piece, 'music.raga')} (membership only, no gamakas); staff ${word(doc.staff, 'music.staff')}.`,
    politeness: 'polite',
    kind: 'dictation',
    change,
  };
}

export const musicModule: SubjectModule = {
  id: 'music',
  compile: compileMusic,
  validatorPrefix: ['music.'],
  validator: validateMusic,
  describe: describeMusic,
  command: musicCommand,
  grounding: MUSIC_GROUNDING,
  afterDictation: musicAfterDictation,
  diff: musicDiff,
};
