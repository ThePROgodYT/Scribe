// Renderers for the physics projections (build-spec M5). Every diagram is an
// SVG with role="img" and an accessible description generated from the same
// scene graph / data it draws; the graph also has a data-table view.

import { AirNode, Check } from '../core/air/types';
import { toLatex, speak } from '../core/math/print';
import { DIR_WORDS, FbdScene, ForceClaim, KIND_NAME, forceLabel } from '../core/physics/fbd';
import { fmt2, niceMax } from '../core/physics/graph';
import { EquationsPayload, ForcesPayload, GraphPayload, ParamsPayload, PhysicsPayload, ProsePayload, SetupPayload, TablePayload, pretty } from '../demos/physics';
import { OralPayload } from '../demos/oral';
import { REVIEW_LABEL } from '../demos/tamil';
import { Tex } from './Tex';

export type FeatureStatus = 'Proven' | 'Proposed' | 'Experimental';

export function StatusTag({ s }: { s: FeatureStatus }) {
  return <span className={`tag tag-${s.toLowerCase()}`}>{s}</span>;
}

/** Proven / Proposed / Experimental label for each physics node type (blueprint tags). */
export function physicsStatus(node: AirNode): FeatureStatus | undefined {
  switch ((node.payload as PhysicsPayload).kind) {
    case 'fbd':
    case 'graph':
    case 'equations':
    case 'table':
      return 'Proposed';
    case 'oral':
      return 'Experimental';
    case 'prose':
      return (node.payload as ProsePayload).lang === 'ta' ? 'Experimental' : 'Proposed';
    default:
      return undefined;
  }
}

const flaggedSentences = (checks: Check[], proseId: string) =>
  new Set(checks.flatMap((c) => (c.verdict === 'conflict' ? c.where ?? [] : [])).filter((w) => w.startsWith(`${proseId}/s`)).map((w) => Number(w.split('/s')[1])));

function ProseView({ node, conflicts }: { node: AirNode; conflicts: Check[] }) {
  const p = node.payload as ProsePayload;
  const flagged = flaggedSentences(conflicts, node.id);
  return (
    <div className="prose">
      <ol className="prose-list">
        {p.sentences.map((s) => (
          <li key={s.n} id={`${node.id}-s${s.n}`} className={`${s.unread ? 'unread' : ''}${flagged.has(s.n) ? ' sent-flag' : ''}`}>
            <span className="sent-num">Sentence {s.n}</span>{' '}
            {flagged.has(s.n) && (
              <span className="sent-flag-tag">
                <span aria-hidden="true">⚠</span> named in a conflict
              </span>
            )}{' '}
            <span className="sent-text">{s.text}</span>
            {s.src && s.src !== s.text && (
              <div className="sent-src" lang="ta">
                <span className="sent-src-label">Your Tamil words:</span> {s.src}
              </div>
            )}
            {s.unread && <span className="amber-tag">Kept as typed</span>}
            {s.notes?.map((n) => (
              <div key={n} className="sent-note">{n}</div>
            ))}
          </li>
        ))}
      </ol>
      {p.glossary.length > 0 && (
        <section className="glossary" aria-label="Physics glossary used">
          <h4>
            Physics glossary used <span className="tag tag-experimental">{REVIEW_LABEL}</span>
          </h4>
          <table>
            <thead>
              <tr>
                <th scope="col">Tamil</th>
                <th scope="col">English</th>
              </tr>
            </thead>
            <tbody>
              {p.glossary.map((g) => (
                <tr key={g.ta}>
                  <td lang="ta">{g.ta}</td>
                  <td>{g.en}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="fine">Terms come only from this curated glossary, never from free translation. A teacher must review them.</p>
        </section>
      )}
    </div>
  );
}

function EquationsView({ node }: { node: AirNode }) {
  const p = node.payload as EquationsPayload;
  return (
    <ol className="eq-list">
      {p.lines.map((l, i) => (
        <li key={l.id}>
          <span className="eq-num">({i + 1})</span>
          <span className="node-math">
            <Tex latex={toLatex(l.expr)} display label={speak(l.expr)} />
          </span>
          <span className="eq-src">{l.sentence ? `from sentence ${l.sentence}` : ''}</span>
        </li>
      ))}
    </ol>
  );
}

function FbdView({ node, description, conflicts }: { node: AirNode; description: string; conflicts: Check[] }) {
  const s = node.payload as FbdScene;
  const id = node.id;
  const flagFriction = conflicts.some((c) => c.checker.startsWith('physics.friction'));
  const { x1, y1, x2, y2 } = s.surface;
  const a = (s.schematicDeg * Math.PI) / 180;
  const R = 42;
  return (
    <figure className="fbd">
      <svg viewBox="0 0 360 260" role="img" aria-labelledby={`${id}-t ${id}-d`} className="fbd-svg">
        <title id={`${id}-t`}>Free-body diagram</title>
        <desc id={`${id}-d`}>{description}</desc>
        <defs>
          <marker id={`${id}-head`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className="fbd-head" />
          </marker>
          <marker id={`${id}-head-flag`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className="fbd-head flagged" />
          </marker>
          <marker id={`${id}-head-applied`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className="fbd-head applied" />
          </marker>
        </defs>
        {s.schematicDeg > 0 && <polygon points={`${x1},${y1} ${x2},${y2} ${x1},${y2}`} className="fbd-incline" />}
        {s.schematicDeg > 0 && s.angleSym && <path d={`M ${x2 - R} ${y2} A ${R} ${R} 0 0 1 ${(x2 - R * Math.cos(a)).toFixed(1)} ${(y2 - R * Math.sin(a)).toFixed(1)}`} className="fbd-angle" />}
        <text x={x2 - R - 20} y={y2 - 8} className="fbd-label">{pretty(s.angleSym)}</text>
        <g transform={`rotate(${s.body.rotDeg} ${s.body.cx} ${s.body.cy})`}>
          <rect x={s.body.cx - s.body.w / 2} y={s.body.cy - s.body.h / 2} width={s.body.w} height={s.body.h} rx="3" className="fbd-block" />
        </g>
        <circle cx={s.body.cx} cy={s.body.cy} r="3" className="fbd-dot" />
        {s.arrows.map((ar) => {
          const flagged = flagFriction && ar.kind === 'friction';
          return (
            <g key={ar.id} className={`fbd-force fbd-${ar.kind}${flagged ? ' flagged' : ''}`}>
              <line x1={ar.x1} y1={ar.y1} x2={ar.x2} y2={ar.y2} className="fbd-arrow" markerEnd={`url(#${id}-head${flagged ? '-flag' : ar.kind === 'applied' ? '-applied' : ''})`} />
              <text x={ar.lx} y={ar.ly} textAnchor="middle" className="fbd-label">
                {ar.label}
                {flagged ? ' ⚠' : ''}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="fbd-desc">{description}</figcaption>
      <p className="fine">
        Derived from the force claims, never drawn by hand. {s.schematicDeg > 0 ? `Schematic: the slope is drawn at ${s.schematicDeg}°${s.angleSym ? `, and ${pretty(s.angleSym)} is symbolic` : ''}.` : 'Schematic.'}
        {s.statedOnly ? ' Where arrows start is layout only.' : ''}
        {s.arrows.length ? ` Legend: ${s.arrows.map((ar) => `${ar.label} = ${KIND_NAME[ar.kind].toLowerCase()}`).join(', ')}.` : ''}
      </p>
    </figure>
  );
}

function GraphView({ node, description }: { node: AirNode; description: string }) {
  const p = node.payload as GraphPayload;
  if (!p.plotted) return <p className="graph-empty">{p.reason}</p>;
  const W = 360;
  const H = 230;
  const L = 52;
  const Rm = 16;
  const T = 14;
  const B = 44;
  const vs = p.points.map((q) => q.v);
  const ymax = niceMax(Math.max(0, ...vs));
  const ymin = Math.min(0, ...vs) < 0 ? -niceMax(-Math.min(...vs)) : 0;
  const sx = (t: number) => L + (t / p.tMax) * (W - L - Rm);
  const sy = (v: number) => T + (1 - (v - ymin) / (ymax - ymin)) * (H - T - B);
  const yt = Array.from({ length: 6 }, (_, i) => ymin + ((ymax - ymin) * i) / 5);
  const xt = Array.from({ length: Math.round(p.tMax) + 1 }, (_, i) => i);
  const id = node.id;
  return (
    <figure className="graph">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={`${id}-gt ${id}-gd`} className="graph-svg">
        <title id={`${id}-gt`}>v–t graph</title>
        <desc id={`${id}-gd`}>{description}</desc>
        {yt.map((v) => (
          <g key={`y${v}`}>
            <line x1={L} x2={W - Rm} y1={sy(v)} y2={sy(v)} className="grid" />
            <text x={L - 6} y={sy(v) + 4} textAnchor="end" className="tick">{+v.toFixed(2)}</text>
          </g>
        ))}
        {xt.map((t) => (
          <text key={`x${t}`} x={sx(t)} y={H - B + 16} textAnchor="middle" className="tick">{t}</text>
        ))}
        <line x1={L} x2={W - Rm} y1={sy(0)} y2={sy(0)} className="axis" />
        <line x1={L} x2={L} y1={T} y2={H - B} className="axis" />
        <polyline points={p.points.map((q) => `${sx(q.t).toFixed(1)},${sy(q.v).toFixed(1)}`).join(' ')} className="series" />
        {p.points.map((q) => (
          <circle key={q.t} cx={sx(q.t)} cy={sy(q.v)} r="2.5" className="pt" />
        ))}
        <text x={(L + W - Rm) / 2} y={H - 8} textAnchor="middle" className="axis-label">t (s)</text>
        <text x={14} y={(T + H - B) / 2} textAnchor="middle" className="axis-label" transform={`rotate(-90 14 ${(T + H - B) / 2})`}>v (m/s)</text>
      </svg>
      <figcaption className="fbd-desc">{description}</figcaption>
      <p className="fine">Derived from equation {p.eqLine?.slice(1)} with {p.inputs}. Slope a = {fmt2(p.a!)} m/s².</p>
      <details className="data-table">
        <summary>Data table ({p.points.length} points)</summary>
        <table>
          <caption className="sr-only">v–t graph data</caption>
          <thead>
            <tr>
              <th scope="col">t (s)</th>
              <th scope="col">v (m/s)</th>
            </tr>
          </thead>
          <tbody>
            {p.points.map((q) => (
              <tr key={q.t}>
                <td>{q.t}</td>
                <td>{fmt2(q.v)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

function TableView({ node }: { node: AirNode }) {
  const p = node.payload as TablePayload;
  return (
    <div className="table-wrap">
      <table className="var-table">
        <caption className="sr-only">Variables and units</caption>
        <thead>
          <tr>
            <th scope="col">Symbol</th>
            <th scope="col">Meaning</th>
            <th scope="col">SI unit</th>
            <th scope="col">Dimension</th>
            <th scope="col">Value</th>
            <th scope="col">From</th>
          </tr>
        </thead>
        <tbody>
          {p.rows.map((r) => (
            <tr key={r.sym}>
              <th scope="row">{r.sym}</th>
              <td>{r.meaning}</td>
              <td>{r.unit}</td>
              <td>{r.dim}</td>
              <td>{r.value ?? '—'}</td>
              <td>{r.source}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ClaimsView({ node }: { node: AirNode }) {
  const p = node.payload as PhysicsPayload;
  if (p.kind === 'setup') {
    const s = p as SetupPayload;
    return (
      <ul className="claims">
        <li>Body: {s.body.sentence !== undefined ? s.body.label : 'not stated'}{s.body.massStated ? `, mass ${s.body.mass}` : ''}{s.body.sentence ? ` (sentence ${s.body.sentence})` : ''}</li>
        {s.motion && <li>Motion: {s.motion.dir === 'rest' ? 'at rest' : s.motion.dir.replace('-', ' the ')}{s.motion.sentence ? ` (sentence ${s.motion.sentence})` : ''}</li>}
        {s.assumptions.map((a) => (
          <li key={a.id}>Assumption: {a.text} (sentence {a.sentence})</li>
        ))}
      </ul>
    );
  }
  if (p.kind === 'forces') {
    return (
      <ul className="claims">
        {(p as ForcesPayload).forces.map((f) => (
          <li key={f.id}>
            {f.id}: {KIND_NAME[f.kind]} {forceLabel(f as ForceClaim)}, {f.dir ? DIR_WORDS[f.dir] : 'no direction stated'}, at the {f.at === 'centre' ? 'centre' : 'contact surface'}
            {f.sentence ? ` (sentence ${f.sentence})` : f.commandSeq ? ` (command, Layer A #${f.commandSeq})` : ''}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ul className="claims">
      {(p as ParamsPayload).params.map((q) => (
        <li key={q.sym}>
          {pretty(q.sym)} = {q.value}
          {q.unit === 'deg' ? '°' : q.unit ? ` ${q.unit}` : ''}
          {q.commandSeq ? ` (command, Layer A #${q.commandSeq})` : q.sentence ? ` (sentence ${q.sentence})` : ''}
        </li>
      ))}
    </ul>
  );
}

function OralView({ node }: { node: AirNode }) {
  const p = node.payload as OralPayload;
  return (
    <div className="oral">
      <p className="oral-q">
        <strong>Question:</strong> {p.question}
      </p>
      {!p.answer ? (
        <p className="fine">Answer in your own words in the dictation box above (Dictate mode), then press Add. Practice mode only.</p>
      ) : (
        <>
          <p>
            <strong>Your answer:</strong> “{p.answer}”
          </p>
          <ul className="oral-points">
            {p.feedback!.map((f) => (
              <li key={f.id} className={f.present ? 'present' : 'missing'}>
                <span className="oral-mark">
                  <span aria-hidden="true">{f.present ? '✔' : '○'}</span> {f.present ? 'Present' : 'Missing'}:
                </span>{' '}
                {f.name}.{' '}
                {f.present ? <span className="oral-quote">In your words: {f.quotes.map((q) => `“${q}”`).join(' and ')}.</span> : <span>{f.hint}</span>}
              </li>
            ))}
          </ul>
          <p className="fine">Rule-based feedback, not a grade. There is no score.</p>
        </>
      )}
    </div>
  );
}

/** `allChecks`: checks of every node, because a conflict on one node can name sentences of the prose. */
export function PhysicsBody({ node, description, allChecks = [] }: { node: AirNode; description: string; allChecks?: Check[] }) {
  const conflicts = node.validation.checks.filter((c) => c.verdict === 'conflict');
  switch ((node.payload as PhysicsPayload).kind) {
    case 'prose':
      return <ProseView node={node} conflicts={allChecks} />;
    case 'equations':
      return <EquationsView node={node} />;
    case 'fbd':
      return <FbdView node={node} description={description} conflicts={conflicts} />;
    case 'graph':
      return <GraphView node={node} description={description} />;
    case 'table':
      return <TableView node={node} />;
    case 'oral':
      return <OralView node={node} />;
    case 'setup':
    case 'forces':
    case 'params':
      return <ClaimsView node={node} />;
    default:
      return null;
  }
}
