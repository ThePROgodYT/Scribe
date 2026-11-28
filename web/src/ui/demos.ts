import { SubjectModule } from '../core/engine';
import { Mode } from '../core/air/types';
import { mathsModule } from '../demos/mathsModule';
import { MATHS_SCRIPT } from '../demos/maths';

export interface ScriptStep {
  label: string; // what the presenter sees / says
  input?: string; // text to send
  command?: boolean; // send as a command (Command toggle)
  reset?: boolean; // start a fresh document first
  mode?: Mode; // switch mode first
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
  { id: 'physics', title: 'Physics: rough incline (hero)', blurb: 'Demo 2. Building next: FBD, v–t graph, conflict, cascade, oral defence.', ready: false, steps: [], examples: [] },
  { id: 'music', title: 'Music: Mayamalavagowla', blurb: 'Demo 3. Planned (M6).', ready: false, steps: [], examples: [] },
  { id: 'code', title: 'Code: binary search', blurb: 'Demo 4. Planned (M7).', ready: false, steps: [], examples: [] },
  { id: 'writing', title: 'Writing: Green Revolution', blurb: 'Demo 5. Planned (M8).', ready: false, steps: [], examples: [] },
];
