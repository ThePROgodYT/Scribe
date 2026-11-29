// Exam-level voice commands (navigation, reading a question, time, submission).
// Pure parsing: anything not recognised here goes to the current question's engine.

import { normaliseCommand, toInt } from '../edit';

export type ExamCommand =
  | { k: 'next' }
  | { k: 'previous' }
  | { k: 'goto'; number: string }
  | { k: 'read'; number?: string }
  | { k: 'list' }
  | { k: 'which' }
  | { k: 'time' }
  | { k: 'where' }
  | { k: 'status' }
  | { k: 'submit' }
  | { k: 'confirm'; explicit: boolean } // not explicit: a bare "yes", which may belong to the engine
  | { k: 'cancel'; explicit: boolean }
  | { k: 'examiner'; what: string };

/** "two" -> "2", "2 A" -> "2a" */
export function questionNumber(s: string): string {
  const t = s.toLowerCase().replace(/^(?:number|no\.?)\s+/, '').trim();
  const n = toInt(t);
  if (Number.isFinite(n) && !/^\d/.test(t)) return String(n);
  return t.replace(/\s+/g, '');
}

export function parseExamCommand(text: string): ExamCommand | undefined {
  const t = normaliseCommand(text).toLowerCase().replace(/’/g, "'").replace(/\s+/g, ' ');
  let m: RegExpMatchArray | null;
  if (/^(?:(?:go to |read )?(?:the )?next question|next)$/.test(t)) return { k: 'next' };
  if (/^(?:(?:go to |go back to |read )?(?:the )?(?:previous|last one|question before)(?: question)?|previous|go back)$/.test(t)) return { k: 'previous' };
  if (/^(?:list|read) (?:all )?(?:the )?questions$/.test(t)) return { k: 'list' };
  if (/^(?:which|what) question (?:am i on|is this)$/.test(t)) return { k: 'which' };
  if ((m = t.match(/^(?:please )?(?:read|repeat|say)(?: out| aloud| me)? (?:the |this |current |the current )?question(?: aloud| again)?(?: (?:number )?((?!aloud|again)\S+(?: [a-z])?))?(?: aloud| again)?$/))) {
    return m[1] ? { k: 'read', number: questionNumber(m[1]) } : { k: 'read' };
  }
  if ((m = t.match(/^(?:go to |open |move to |answer |show )?(?:the )?question (?:number )?(\S+(?: [a-z])?)$/))) return { k: 'goto', number: questionNumber(m[1]) };
  if (/^(?:how much time (?:is|do i have) (?:left|remaining)|how much time(?: do i have)?|how long (?:do i have|is)(?: left)?|time left|time remaining|what(?:'s| is) the time left|time)$/.test(t)) return { k: 'time' };
  if (/^where am i$/.test(t)) return { k: 'where' };
  if (/^status$/.test(t)) return { k: 'status' };
  if (/^(?:(?:submit|hand in)(?: (?:my |the )?(?:answers?|papers?|exam|scripts?)| everything| now| it)?|finish (?:my |the )?(?:exam|paper))$/.test(t)) return { k: 'submit' };
  if (/^(?:confirm|yes,?) (?:submit|submission|confirm)$/.test(t)) return { k: 'confirm', explicit: true };
  if (/^(?:yes|confirm)$/.test(t)) return { k: 'confirm', explicit: false };
  if (/^(?:cancel (?:submit|submission)|don't submit|do not submit)$/.test(t)) return { k: 'cancel', explicit: true };
  if (/^(?:no|cancel)$/.test(t)) return { k: 'cancel', explicit: false };
  if (/^(?:pause|resume|stop the clock|start the clock)(?: the)?(?: exam| clock| timer)?$/.test(t)) return { k: 'examiner', what: 'Pausing or resuming the exam' };
  if (/^(?:(?:add|give me|i need|grant)(?: some)? )?(?:extra|more) time$/.test(t)) return { k: 'examiner', what: 'Extra time' };
  if (/^sign ?off(?: the)?(?: exam| paper)?$/.test(t)) return { k: 'examiner', what: 'Sign-off' };
  if (/^(?:(?:switch|change|go|set)(?: mode)?(?: to)? )?(?:practice|scribe|assessment) mode$/.test(t) || /^(?:leave|exit|end) (?:the )?exam(?: mode)?$/.test(t)) return { k: 'examiner', what: 'Changing the mode' };
  return undefined;
}
