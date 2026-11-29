import { SubjectModule } from '../core/engine';
import { Mode } from '../core/air/types';
import { mathsModule } from '../demos/mathsModule';
import { MATHS_SCRIPT } from '../demos/maths';
import { physicsModule } from '../demos/physicsModule';
import { PHYSICS_SCRIPT } from '../demos/physics';
import { musicModule } from '../demos/musicModule';
import { MUSIC_SCRIPT } from '../demos/music';
import { codeModule } from '../demos/codeModule';
import { CODE_SCRIPT } from '../demos/code';
import { writingModule } from '../demos/writingModule';
import { WRITING_SCRIPT } from '../demos/writing';

export interface ScriptStep {
  label: string; // what the presenter sees / says
  input?: string; // text to send
  command?: boolean; // send as a command (Command toggle)
  reset?: boolean; // start a fresh document first
  mode?: Mode; // switch mode first
  ttsLang?: string; // set the read-back language selector first (e.g. 'ta-IN')
}

export interface DemoDef {
  id: string;
  title: string;
  blurb: string;
  ready: boolean;
  module?: SubjectModule;
  steps: ScriptStep[];
  examples: string[];
}

export const DEMOS: DemoDef[] = [
  {
    id: 'maths',
    title: 'Maths: integration by parts',
    blurb: 'Demo 1. Dictate a derivation; every step is checked by differentiating it.',
    ready: true,
    module: mathsModule,
    examples: [MATHS_SCRIPT.correct, MATHS_SCRIPT.ambiguous, 'y equals x squared plus 2 x plus 1'],
    steps: [
      { label: 'Student dictates the by-parts solution (keyboard text, L1).', input: MATHS_SCRIPT.correct, reset: true, mode: 'practice' },
      { label: 'Command: "read step 2".', input: 'read step 2', command: true },
      { label: 'Voice edit: "in the final answer take e to the x common".', input: 'in the final answer take e to the x common', command: true },
      { label: 'Command: "read what changed".', input: 'read what changed', command: true },
      { label: 'Command: "undo".', input: 'undo', command: true },
      { label: 'New attempt with an error: "… plus e to the x plus C".', input: MATHS_SCRIPT.wrong, reset: true },
      { label: 'Command: "check my answer". The conflict names both places.', input: 'check my answer', command: true },
      { label: 'Ambiguous dictation: SCRIBE asks only because the readings differ.', input: MATHS_SCRIPT.ambiguous, reset: true },
      { label: 'Student answers: "first".', input: 'first' },
      { label: 'Voice edit on "it": "change the denominator to x plus one".', input: 'change the denominator to x plus one', command: true },
      { label: 'Switch to SCRIBE mode and dictate the wrong answer again: no hint is given.', input: MATHS_SCRIPT.wrong, reset: true, mode: 'scribe' },
      { label: 'In scribe mode, machine algebra is refused.', input: 'take e to the x common', command: true },
      { label: 'Back to practice mode.', mode: 'practice' },
    ],
  },
  {
    id: 'physics',
    title: 'Physics: rough incline (hero)',
    blurb: 'Demo 2. One explanation, five linked projections: prose, equations, free-body diagram, v–t graph, units table.',
    ready: true,
    module: physicsModule,
    examples: [PHYSICS_SCRIPT.correct, PHYSICS_SCRIPT.conflict, PHYSICS_SCRIPT.tamil],
    steps: [
      { label: 'Student dictates the incline explanation (6 sentences, keyboard text, L1). Five linked projections appear.', input: PHYSICS_SCRIPT.correct, reset: true, mode: 'practice', ttsLang: 'en-IN' },
      { label: 'Command: "check my answer". Units, ΣF = ma and graph slope are Verified; prose vs claims is only Consistent (heuristic).', input: 'check my answer', command: true },
      { label: 'Command: "read the free-body diagram". The description is generated from the same scene graph as the SVG.', input: 'read the free-body diagram', command: true },
      { label: 'New attempt: sentence 3 says friction acts DOWN the slope. SCRIBE names both sentences and asks; the diagram follows the student.', input: PHYSICS_SCRIPT.conflict, reset: true },
      { label: 'The student decides: dictates "Friction acts up the slope." SCRIBE never auto-corrects.', input: PHYSICS_SCRIPT.resolve },
      { label: 'Cascade (voice edit): "Add an applied force F up the slope at the centre". The derived FBD updates; the equations are flagged stale.', input: PHYSICS_SCRIPT.addForce, command: true },
      { label: 'The student fixes the equation by dictating it, with values for F and m.', input: PHYSICS_SCRIPT.fixEquation },
      { label: 'Voice edit: "Make the angle 30 degrees". Only the v–t graph and the variables table refresh.', input: PHYSICS_SCRIPT.angle, command: true },
      { label: 'Command: "undo". The angle change is reversed through its inverse ops.', input: 'undo', command: true },
      { label: 'Oral defence (Experimental, practice only): "Start oral defence".', input: PHYSICS_SCRIPT.oral, command: true },
      { label: 'The student answers in text. The feedback quotes their words and lists what is present or missing. There is no score.', input: PHYSICS_SCRIPT.oralAnswer },
      { label: 'Tamil variant: Tamil dictation in, English output. The glossary is marked "needs teacher review".', input: PHYSICS_SCRIPT.tamil, reset: true },
      { label: 'Command: "read back in Tamil". The read-back language switches to Tamil (ta-IN).', input: PHYSICS_SCRIPT.tamilReadBack, command: true, ttsLang: 'ta-IN' },
      { label: 'Switch to SCRIBE mode and dictate the friction-down version: no conflict, no hint, notation checks only.', input: PHYSICS_SCRIPT.conflict, reset: true, mode: 'scribe', ttsLang: 'en-IN' },
      { label: 'In scribe mode, oral defence is refused (policy_forbidden).', input: PHYSICS_SCRIPT.oral, command: true },
      { label: 'Back to practice mode.', mode: 'practice' },
    ],
  },
  {
    id: 'music',
    title: 'Music: Mayamalavagowla',
    blurb: 'Demo 3. Sarali varisai 1 in Adi tala: one set of swara events, a swara grid and a Western staff (Sa = C).',
    ready: true,
    module: musicModule,
    examples: [MUSIC_SCRIPT.correct, MUSIC_SCRIPT.explicit, MUSIC_SCRIPT.short],
    steps: [
      { label: 'Student dictates the first sarali varisai in Mayamalavagowla, Adi tala (keyboard text, L1). A swara grid and a Western staff with Sa = C appear.', input: MUSIC_SCRIPT.correct, reset: true, mode: 'practice', ttsLang: 'en-IN' },
      { label: 'Command: "check my answer". The meter is Verified (exact rational sums); raga membership is only Consistent (no phrases, no gamakas).', input: 'check my answer', command: true },
      { label: 'Command: "read the swara grid". Anga markers: 4 + 2 + 2.', input: 'read the swara grid', command: true },
      { label: 'Command: "read the staff". The text description is generated from the same scene as the drawing.', input: 'read the staff', command: true },
      { label: 'Command: "play the piece". WebAudio plays plain tones, without gamakas.', input: MUSIC_SCRIPT.play, command: true },
      { label: 'Voice edit: "Change the fourth swara to Ma2". SCRIBE applies it and warns: Ma2 is an anya swara. It names both places and asks.', input: MUSIC_SCRIPT.anya, command: true },
      { label: 'Command: "undo". The edit is reversed through its inverse ops.', input: 'undo', command: true },
      { label: 'Staff edit: "Make the fourth note F sharp". Same event, same warning: F sharp is Ma2 with Sa = C.', input: MUSIC_SCRIPT.fSharp, command: true },
      { label: 'The student decides: "Keep it as an anya swara". The warning clears, but SCRIBE does not call Ma2 a member of the raga.', input: MUSIC_SCRIPT.keep, command: true },
      { label: 'Command: "undo the last two". Both edits are reversed.', input: 'undo the last two', command: true },
      { label: 'Export MusicXML (Export button on the piece, or by voice).', input: MUSIC_SCRIPT.exportXml, command: true },
      { label: 'Export MIDI.', input: MUSIC_SCRIPT.exportMidi, command: true },
      { label: 'New attempt with only seven swaras. The meter check fails: the avartana is one akshara short. Nothing is auto-completed.', input: MUSIC_SCRIPT.short, reset: true },
      { label: 'Switch to SCRIBE mode and dictate the full line: notation only, no checks, no hints.', input: MUSIC_SCRIPT.correct, reset: true, mode: 'scribe' },
      { label: 'In scribe mode the same voice edit is applied, with no anya warning.', input: MUSIC_SCRIPT.anya, command: true },
      { label: 'Back to practice mode: the raga check runs again on the same notation.', mode: 'practice' },
    ],
  },
  {
    id: 'code',
    title: 'Code: binary search',
    blurb: 'Demo 4. One algorithm in plain English, three linked views: pseudocode, Python and a flowchart. Tests run in the browser.',
    ready: true,
    module: codeModule,
    examples: [CODE_SCRIPT.natural, CODE_SCRIPT.bug, CODE_SCRIPT.indian],
    steps: [
      { label: 'Student dictates binary search in plain English (keyboard text, L1), with the loop condition “low is less than high”. Pseudocode, Python and a flowchart appear, all derived from the same steps. The three views agree (Verified, structure only).', input: CODE_SCRIPT.natural, reset: true, mode: 'practice', ttsLang: 'en-IN' },
      { label: 'Command: "run the tests". AI tests (expected answers from a linear search) fail, and the failure is localised heuristically: "most suspicious", never "the bug is".', input: CODE_SCRIPT.runTests, command: true },
      { label: 'The student adds a test of their own by dictation: "Test: in 1 3 5 7 find 7 expect 3". It is labelled student, and it fails too.', input: CODE_SCRIPT.studentTest },
      { label: 'Voice edit: "Change the loop condition to low less than or equal to high". All three views change, the tests re-run, and only what changed is read back. Tests pass: Consistent, never Verified.', input: CODE_SCRIPT.fixLoop, command: true },
      { label: 'Command: "read line 4". Pseudocode line, Python line and flowchart box map to each other, with the student’s own words.', input: CODE_SCRIPT.readLine, command: true },
      { label: 'Command: "undo". The edit is reversed through its inverse ops and the tests fail again.', input: 'undo', command: true },
      { label: 'Command: "redo".', input: 'redo', command: true },
      { label: 'Export Python: the .py file is exactly the Python shown.', input: CODE_SCRIPT.exportPy, command: true },
      { label: 'Export HTML: a print page with all three views and the flowchart description (answer only, no test results).', input: CODE_SCRIPT.exportHtml, command: true },
      { label: 'New attempt with the bug: “otherwise if mid is less than the target, set high to mid minus one”. The tests fail and SCRIBE names pseudocode, Python and flowchart locations and quotes the student’s words. It asks whether “mid” meant the index or the item at mid.', input: CODE_SCRIPT.bug, reset: true },
      { label: 'Voice edit of a condition by line number. The condition changes in all views; the assignment is still suspicious.', input: CODE_SCRIPT.breakCond, command: true },
      { label: 'Command: "undo". The condition goes back.', input: 'undo', command: true },
      { label: 'A sentence SCRIBE cannot read is kept exactly as typed (amber), in the review queue. The algorithm is marked incomplete and no tests run.', input: CODE_SCRIPT.unreadable, reset: true },
      { label: 'Switch to SCRIBE mode and dictate the bug version: transcription and notation only. No tests, no localisation, no hints.', input: CODE_SCRIPT.bug, reset: true, mode: 'scribe' },
      { label: 'In scribe mode, "run the tests" is refused (policy_forbidden).', input: CODE_SCRIPT.runTests, command: true },
      { label: 'Back to practice mode: the same algorithm is checked again.', mode: 'practice' },
    ],
  },
  {
    id: 'writing',
    title: 'Writing: Green Revolution',
    blurb: 'Demo 5. A long history answer: self-corrections, headings and a list from your words, a simulated polish with a meaning lock, and a 150-word cut plan you approve.',
    ready: true,
    module: writingModule,
    examples: [WRITING_SCRIPT.dictation, WRITING_SCRIPT.ambiguous, 'Heading: Causes. Wheat and rice were the main crops, in about 40 percent, no wait, about 60 percent of the irrigated land. New paragraph. There were two reasons. First, new seeds. Second, more water.'],
    steps: [
      { label: 'Student dictates about 245 words (keyboard text, L1), with a self-correction (“no wait”), fillers, a doubled word and a misspelling. Headings, paragraphs and the effects list appear only from the words said. The struck words stay in the provenance.', input: WRITING_SCRIPT.dictation, reset: true, mode: 'practice', ttsLang: 'en-IN' },
      { label: 'Command: "check my answer". Structure, an exact word count and the claim diff (heuristic). It says plainly that SCRIBE does not check historical facts.', input: WRITING_SCRIPT.checkAnswer, command: true },
      { label: 'Command: "read paragraph 1". Reads the words, then where the self-correction came from.', input: WRITING_SCRIPT.readPara, command: true },
      { label: 'Command: "polish my answer". Labelled: Simulated polish (fixed rules, no AI model). Safe edits are applied as T2 and shown as diffs. The claim diff catches “many farmers” becoming “most farmers”, reclassifies it as T3 and holds it.', input: WRITING_SCRIPT.polish, command: true },
      { label: 'Command: "read change 1". The held change is read back with both wordings and the reason. The sentence in your answer still has your words.', input: WRITING_SCRIPT.readChange, command: true },
      { label: 'Command: "reject change 1". Your wording stays.', input: WRITING_SCRIPT.reject, command: true },
      { label: 'Command: "undo". The rejection is reversed through its inverse op: the change is held again.', input: 'undo', command: true },
      { label: 'Command: "Make it a 150-word exam answer". A suggestion only: it lists each claim it would drop, quoting it, states its rule, and removes nothing.', input: WRITING_SCRIPT.cut150, command: true },
      { label: 'Command: "read cut 1".', input: WRITING_SCRIPT.readCut, command: true },
      { label: 'The student keeps one sentence: "keep cut 3". It is protected.', input: 'keep cut 3', command: true },
      { label: 'The student keeps another: "keep cut 7" (“It also changed which crops were grown…”). The cut before it now carries a warning, because the kept sentence would start with “It” with nothing for it to refer to.', input: 'keep cut 7', command: true },
      { label: 'The student approves one cut: "approve cut 1". Only this sentence is removed.', input: 'approve cut 1', command: true },
      { label: '"approve cut 2".', input: 'approve cut 2', command: true },
      { label: '"approve cut 4".', input: 'approve cut 4', command: true },
      { label: '"approve cut 5". Words remain over the limit, and SCRIBE says so with an exact count: the limit is not met.', input: 'approve cut 5', command: true },
      { label: '"approve cut 6", the one with the warning. The student decided with the warning in front of them. A heading or a list lead-in left thin is mentioned, never removed silently.', input: 'approve cut 6', command: true },
      { label: 'Command: "plan the cuts again". New suggestions, with the sentences you kept protected.', input: 'plan the cuts again', command: true },
      { label: 'A self-correction SCRIBE cannot place with certainty (“in Punjab in 1966, no wait in Haryana”): every word is kept as typed (amber) and goes to the review queue.', input: WRITING_SCRIPT.ambiguous },
      { label: 'Command: "export as Markdown". The answer only: no held changes, diffs, cut plan or checks.', input: WRITING_SCRIPT.exportMd, command: true },
      { label: 'Command: "export as HTML". LaTeX, Word and PDF are in the Export panel.', input: WRITING_SCRIPT.exportHtml, command: true },
      { label: 'Switch to SCRIBE mode and dictate the same words: the self-correction is still applied (T0, you said it), but there is no feedback and no hint.', input: WRITING_SCRIPT.dictation, reset: true, mode: 'scribe' },
      { label: 'In scribe mode, "polish my answer" is refused (policy_forbidden).', input: WRITING_SCRIPT.polish, command: true },
      { label: 'In scribe mode, "Make it a 150-word exam answer" is refused (policy_forbidden).', input: WRITING_SCRIPT.cut150, command: true },
      { label: 'A voice edit still works in scribe mode, because it is your own instruction: "change fertiliser to fertilizer in sentence 1".', input: WRITING_SCRIPT.scribeEdit, command: true },
      { label: 'Back to practice mode. Polish, held changes and cuts are available again; they never carried into the exam mode.', mode: 'practice' },
    ],
  },
];
