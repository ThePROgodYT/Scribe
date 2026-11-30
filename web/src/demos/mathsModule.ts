import { SubjectModule } from '../core/engine';
import { AirNode } from '../core/air/types';
import { speak, numberWords } from '../core/math/print';
import { compileMaths, validateMath, mathExprOf, setMathExpr, MathPayload } from './maths';
import { MATHS_GROUNDING } from './mathsGrounding';
import { mathsReading } from './mathsReading';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const mathsModule: SubjectModule = {
  id: 'maths',
  compile: compileMaths,
  validatorPrefix: ['math.', 'text.raw'],
  validator: validateMath,
  describe(node: AirNode, level) {
    const p = node.payload as MathPayload;
    const name = cap(node.spoken_names[0] ?? 'This');
    switch (p.kind) {
      case 'problem':
        return `${name}, the problem: ${speak(p.expr, level)}.`;
      case 'parts': {
        const du = p.du ? (p.du.k === 'num' && p.du.v === 1 ? 'd x' : `${speak(p.du, level)} d x`) : 'not given';
        return `${name}, by parts: u equals ${speak(p.u, level)}, and d v equals ${speak(p.dv, level)} d x. So d u equals ${du}, and v equals ${p.v ? speak(p.v, level) : 'not given'}.`;
      }
      case 'step':
        return p.lhs ? `${name}: ${speak(p.lhs, level)} equals ${speak(p.rhs, level)}.` : `${name}: equals ${speak(p.rhs, level)}.`;
      case 'equation':
        return p.pending ? `${name}: waiting for your answer. ${p.pending.question}` : `${name}: ${speak(p.expr, level)}.${p.ai ? ` An AI reading by ${p.ai.by}, picked by you.` : ''}`;
      case 'raw':
        return `${name}: kept exactly as typed, "${p.text}". ${p.reason}.`;
    }
  },
  getExpr: mathExprOf,
  setExpr: (node, expr) => setMathExpr(node.payload as MathPayload, expr),
  grounding: MATHS_GROUNDING,
  reading: mathsReading,
  summary(store) {
    const steps = store.all().filter((n) => n.role?.startsWith('derivation')).length;
    return steps ? `The derivation has ${numberWords(steps)} steps.` : '';
  },
};
