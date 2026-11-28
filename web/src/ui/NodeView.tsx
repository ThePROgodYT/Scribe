import katex from 'katex';
import { AirNode, Check, Verdict } from '../core/air/types';
import { MathPayload } from '../demos/maths';
import { toLatex } from '../core/math/print';
import { MathNode } from '../core/math/ast';

const VERDICT: Record<Verdict, { icon: string; word: string }> = {
  verified: { icon: '✔', word: 'Verified' },
  consistent: { icon: '≈', word: 'Consistent' },
  unchecked: { icon: '○', word: 'Not checked' },
  conflict: { icon: '⚠', word: 'Conflict' },
  invalid: { icon: '✖', word: 'Invalid' },
};

export function VerdictBadge({ v, small }: { v: Verdict; small?: boolean }) {
  const d = VERDICT[v];
  return (
    <span className={`verdict verdict-${v}${small ? ' small' : ''}`}>
      <span aria-hidden="true">{d.icon}</span> {d.word}
    </span>
  );
}

export function Tex({ latex, display = false, label }: { latex: string; display?: boolean; label?: string }) {
  const html = katex.renderToString(latex, { output: 'htmlAndMathml', throwOnError: false, displayMode: display });
  return <span className="tex" aria-label={label} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function payloadLatex(p: MathPayload): string | undefined {
  switch (p.kind) {
    case 'problem':
      return toLatex(p.expr);
    case 'parts': {
      const a = `u = ${toLatex(p.u)}, \\quad dv = ${toLatex(p.dv)}\\,dx`;
      const b = p.du && p.v ? ` \\qquad du = ${p.du.k === 'num' && p.du.v === 1 ? '' : toLatex(p.du)}\\,dx, \\quad v = ${toLatex(p.v)}` : '';
      return a + b;
    }
    case 'step':
      return p.lhs ? `${toLatex(p.lhs)} = ${toLatex(p.rhs)}` : `= ${toLatex(p.rhs)}`;
    case 'equation':
      return toLatex(p.expr);
    default:
      return undefined;
  }
}

function CheckLine({ c }: { c: Check }) {
  return (
    <li className={`check check-${c.verdict}`}>
      <VerdictBadge v={c.verdict} small /> <span>{c.detail}</span>
      <span className="checker"> · {c.checker}</span>
      {c.question && <div className="check-question">{c.question}</div>}
    </li>
  );
}

export function NodeView(props: {
  node: AirNode;
  index: number;
  selected: boolean;
  speech: string;
  onSelect: () => void;
  onRead: () => void;
  onAnswer: (choice: 'first' | 'second') => void;
  onRestore?: () => void;
  canRestore: boolean;
}) {
  const { node, selected } = props;
  const p = node.payload as MathPayload;
  const latex = payloadLatex(p);
  const name = node.spoken_names[0] ?? node.type;
  const headingId = `h-${node.id}`;
  return (
    <article
      className={`node${selected ? ' selected' : ''}${node.amber ? ' amber' : ''} status-${node.validation.status}`}
      aria-labelledby={headingId}
      tabIndex={-1}
      onFocus={props.onSelect}
      onClick={props.onSelect}
    >
      <header className="node-head">
        <h3 id={headingId}>
          {name.charAt(0).toUpperCase() + name.slice(1)}
          <span className="node-type"> {node.type}</span>
        </h3>
        <VerdictBadge v={node.validation.status} />
      </header>

      {latex && <div className="node-math"><Tex latex={latex} display label={props.speech} /></div>}

      {p.kind === 'raw' && (
        <p className="raw">
          <span className="amber-tag">Kept as typed</span> “{p.text}”
        </p>
      )}

      {p.kind === 'equation' && p.pending && (
        <div className="clarify" role="group" aria-label="Clarification question">
          <p className="clarify-q">{p.pending.question}</p>
          <div className="clarify-options">
            {p.pending.readings.map((r, i) => (
              <button key={i} type="button" onClick={() => props.onAnswer(i === 0 ? 'first' : 'second')}>
                <span className="opt-num">{i === 0 ? 'First' : 'Second'}:</span> <Tex latex={toLatex(r.ast as MathNode)} label={r.label} />
              </button>
            ))}
          </div>
        </div>
      )}

      <ul className="checks">
        {node.validation.checks.map((c, i) => (
          <CheckLine key={i} c={c} />
        ))}
      </ul>

      <div className="node-actions">
        <button type="button" onClick={props.onRead}>Read aloud</button>
        {props.canRestore && props.onRestore && (
          <button type="button" onClick={props.onRestore}>Restore original</button>
        )}
        <span className="provenance-hint">
          From Layer A #{node.source.utterances.map((u) => u.id).join(', #')} · {node.source.transform}
          {node.version > 1 ? ` · v${node.version}` : ''}
        </span>
      </div>
    </article>
  );
}
