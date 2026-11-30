// The examiner's three documents (blueprint §10), made from a submitted bundle:
//   1. the answer script: every question with the candidate's answer, and the verification hash
//   2. the original-intent transcript: Layer A, verbatim, plus the refused attempts (not part of any answer)
//   3. the transformation report: every change with its class, time and the clarification that justified it
// There is NO QR code: a QR encoder could not be checked against an independent one here, and a wrong
// code is worse than none. The hash is printed in full.

import type { DocBlock, ExportDoc, Inline } from '../../core/doc';
import { AnswerBundle, BundleQuestion } from '../../core/exam';
import { answerBlocks } from '../exports/subjectDoc';

const t = (s: string): Inline => ({ t: 'text', s });
const strong = (s: string): Inline => ({ t: 'strong', s });
const para = (...inlines: Inline[]): DocBlock => ({ k: 'para', inlines });
const h = (s: string, level: 1 | 2 | 3 = 2): DocBlock => ({ k: 'heading', level, inlines: [t(s)] });
const cell = (s: string | number): Inline[] => [t(String(s))];

export const NO_QR_NOTE = 'No QR code is printed: SCRIBE has no QR encoder that has been checked against an independent one, so the hash is given in full instead.';

const marks = (q: BundleQuestion) => (q.marks === undefined ? '' : ` (${q.marks} mark${q.marks === 1 ? '' : 's'})`);

/** `signing`: for a signed sitting, how this file stands to the server's signed record. */
function head(b: AnswerBundle, what: string, signing?: string): DocBlock[] {
  return [
    para(strong(`${what}. `), t(`${b.paper.title}, ${b.paper.examiningBody}. Mode: ${b.paper.mode}. Status: ${b.status}.`)),
    para(strong('Verification hash (SHA-256): ')),
    { k: 'code', text: b.verificationHash },
    para(t(NO_QR_NOTE)),
    para(t(b.notice)),
    ...(signing ? [para(strong('Signing: '), t(signing))] : []),
  ];
}

export function answerScriptDoc(b: AnswerBundle, signing?: string): ExportDoc {
  const blocks: DocBlock[] = [...head(b, 'Answer script', signing)];
  for (const q of b.questions) {
    blocks.push(h(`Question ${q.number}${marks(q)}`));
    blocks.push(para(strong('The question: '), t(q.text)));
    if (q.answer.length) blocks.push(...answerBlocks(q.answer));
    else blocks.push(para(t('No answer was given to this question.')));
    if (q.withheld.count) blocks.push(para(strong('Left out of the answer: '), t(q.withheld.note)));
  }
  const e = b.examiner;
  blocks.push(h('Notes for the examiner'));
  blocks.push({
    k: 'list',
    ordered: false,
    items: [
      [t(`Started ${e.startedAt}; submitted ${e.submittedAt}${e.signedOffAt ? `; signed off ${e.signedOffAt} by ${e.signedOffBy ?? 'unknown'} (name as typed, not authenticated)` : '; not signed off'}.`)],
      [t(`Time: ${b.paper.baseMinutes} minutes plus ${b.paper.compensatoryMinutes} compensatory. ${b.paper.compensatoryRule}`)],
      [t(e.extraTime.length ? `Extra time: ${e.extraTime.map((x) => `${x.minutes} minutes (${x.reason}, by ${x.by})`).join('; ')}.` : 'No extra time was given.')],
      [t(`Pauses: ${e.pauses}. Integrity events recorded: ${e.integrity.length}.`)],
      [t(e.unanswered.length ? `Unanswered: question ${e.unanswered.join(', ')}.` : 'Every question has an answer.')],
      [t(e.withheld.length ? `Objects left out because they do not map to the candidate's words: ${e.withheld.map((w) => `question ${w.number} (${w.count})`).join(', ')}.` : 'Nothing was left out.')],
      [t(`Refused attempts after time was up or while the exam was paused: ${e.lateAttempts.length}. They are in the transcript and are not part of any answer.`)],
    ],
  });
  return { title: `${b.paper.title}: answer script`, lang: 'en', blocks };
}

export function transcriptDoc(b: AnswerBundle, signing?: string): ExportDoc {
  const blocks: DocBlock[] = [...head(b, 'Original-intent transcript', signing), para(t('Layer A: exactly what the candidate typed or said, in order, with the input source of each line. Nothing here was corrected.'))];
  for (const q of b.questions) {
    blocks.push(h(`Question ${q.number}`));
    if (!q.transcript.length) {
      blocks.push(para(t('Nothing was entered.')));
      continue;
    }
    blocks.push({
      k: 'table',
      header: ['#', 'Kind', 'Input', 'Words'].map(cell),
      rows: q.transcript.map((e) => [cell(e.seq), cell(e.kind), cell(`${e.layer}: ${e.source}`), cell(e.text)]),
    });
  }
  blocks.push(h('Refused attempts (not part of any answer)'));
  const all = [...b.examiner.earlyAttempts.map((a) => ({ ...a, when: 'before the start' })), ...b.examiner.lateAttempts.map((a) => ({ ...a, when: `${a.state.replace('_', ' ')}` }))];
  if (!all.length) blocks.push(para(t('There were none.')));
  else {
    blocks.push({
      k: 'table',
      header: ['Question', 'When', 'Input', 'Words'].map(cell),
      rows: all.map((a) => [cell(b.questions.find((q) => q.id === a.question)?.number ?? a.question), cell(a.when), cell(`${a.layer}: ${a.source}`), cell(a.text)]),
    });
  }
  return { title: `${b.paper.title}: original-intent transcript`, lang: 'en', blocks };
}

export function reportDoc(b: AnswerBundle, signing?: string): ExportDoc {
  const blocks: DocBlock[] = [
    ...head(b, 'Transformation report', signing),
    para(t('Every change to the answer, with its class (T0 transcription, T1 notation), the time on the candidate\'s device, and the clarification that justified it. T2 to T4 never occur in an exam; the verifier rejects them.')),
  ];
  for (const q of b.questions) {
    blocks.push(h(`Question ${q.number}`));
    if (!q.report.length) {
      blocks.push(para(t('No changes.')));
      continue;
    }
    blocks.push({
      k: 'table',
      header: ['Op', 'Class', 'Time', 'What', 'Before', 'After', 'State', 'Words it came from'].map(cell),
      rows: q.report.map((r) => [
        cell(r.op), cell(r.class), cell(r.time), cell(`${r.label} (${r.object})`), cell(r.before), cell(r.after), cell(r.status),
        cell(r.sources.map((s) => `#${s.seq} "${s.text}"`).join('; ') + (r.clarification ? ` Clarification #${r.clarification.seq}: "${r.clarification.text}".` : '')),
      ]),
    });
  }
  blocks.push(h('Session events'));
  blocks.push({
    k: 'table',
    header: ['#', 'Time', 'Who', 'Event'].map(cell),
    rows: b.session.filter((e) => !['navigate', 'command', 'time_warning'].includes(e.kind)).map((e) => [cell(e.seq), cell(new Date(e.ts).toISOString()), cell(e.by ? `${e.actor} (${e.by})` : e.actor), cell(e.kind.replace(/_/g, ' '))]),
  });
  return { title: `${b.paper.title}: transformation report`, lang: 'en', blocks };
}
