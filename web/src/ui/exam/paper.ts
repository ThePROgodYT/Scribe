// The built-in sample paper, and the subject modules an exam question can use.
// Questions are worded neutrally: none of them contains its answer or names the method.

import type { SubjectModule } from '../../core/engine';
import type { PaperInput } from '../../core/exam';
import { codeModule } from '../../demos/codeModule';
import { mathsModule } from '../../demos/mathsModule';
import { musicModule } from '../../demos/musicModule';
import { physicsModule } from '../../demos/physicsModule';
import { writingModule } from '../../demos/writingModule';

export const EXAM_MODULES: Record<string, SubjectModule> = { maths: mathsModule, physics: physicsModule, code: codeModule, writing: writingModule, music: musicModule };

export const SUBJECT_LABEL: Record<string, string> = { maths: 'Maths', physics: 'Physics', code: 'Code', writing: 'Writing', music: 'Music' };

export function samplePaper(): PaperInput {
  return {
    title: 'SCRIBE sample paper',
    examiningBody: 'Sample school (prototype)',
    mode: 'scribe',
    baseMinutes: 60,
    questions: [
      { number: '1', module: 'maths', marks: 4, text: 'Find the integral of x e^x with respect to x. Show each step of your working.' },
      { number: '2', module: 'physics', marks: 6, text: 'A block of mass m slides down a rough slope inclined at an angle θ to the horizontal. The coefficient of kinetic friction is μ. Describe the forces on the block and find its acceleration.' },
      { number: '3', module: 'code', marks: 5, text: 'Write an algorithm that takes a sorted list of numbers and a target number, and gives the position of the target in the list, or -1 if it is not there. Give it in pseudocode and in Python.' },
      { number: '4', module: 'writing', marks: 5, text: 'Explain the causes and the effects of the Green Revolution in India. Write about 150 words.' },
      { number: '5', module: 'music', marks: 3, text: 'Notate the first sarali varisai in raga Mayamalavagowla, in Adi tala.' },
    ],
  };
}
