// Turning a reading the student picked into ops. The op class is fixed here: T4, by the AI proposal actor, whatever the
// reading is. So exam policy refuses the ops, grounding refuses the node, and "show only AI-touched" finds it.

import type { SubjectModule } from '../core/engine';
import { AirNode } from '../core/air/types';
import { makeNode } from '../core/air/store';
import { EquationPayload, MathPayload } from './maths';

const MODEL = /^[\w.:@-]{1,80}$/;

export const mathsReading: NonNullable<SubjectModule['reading']> = {
  words: (node) => {
    const p = node.payload as MathPayload;
    return node.type === 'text.raw' && node.amber && p.kind === 'raw' ? p.text : undefined;
  },
  ops: (node, { ast, label }, { answer, index, of, model }, store) => {
    const words = (node.payload as { text: string }).text;
    const numbers = store.all().flatMap((n) => n.spoken_names).map((x) => Number(x.match(/^equation (\d+)$/)?.[1] ?? 0));
    const payload: EquationPayload = {
      kind: 'equation',
      expr: ast,
      ai: { by: 'Claude', ...(model && MODEL.test(model) ? { model } : {}), words, picked: index, of },
    };
    const made = makeNode<EquationPayload>(
      {
        type: 'math.equation',
        payload,
        order: node.order, // where the unread words stood
        spoken_names: [`equation ${Math.max(0, ...numbers) + 1}`],
        // the words it was read from, and the answer that picked it
        source: { utterances: [...node.source.utterances, { id: answer.seq, span: [0, answer.text.length] }], transform: 'T4' },
        confidence: { parse: 0 }, // SCRIBE's parser could not read it
        aiTouched: true,
      },
      store,
    );
    const as = { transform: 'T4', actor: 'ai_proposal' } as const;
    return [
      { kind: 'delete', target: node.id, ...as, label: 'the unread words give way to an AI reading (they stay in Layer A)' },
      { kind: 'insert', target: made.id, node: made as AirNode, ...as, label: `AI reading ${index} of ${of} by Claude, picked by the student: ${label}` },
    ];
  },
};
