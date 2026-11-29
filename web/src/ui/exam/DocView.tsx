// A read-only view of an answer, drawn from the same blocks the exports use. No verdicts, no checks, no
// buttons: it is what the candidate sees in an exam, and what the examiner's script is made from.

import type { DocBlock, Inline } from '../../core/doc';
import { imageUri } from '../../core/doc/safe';
import { Tex } from '../Tex';

function Inlines({ xs }: { xs: Inline[] }) {
  return (
    <>
      {xs.map((x, i) => {
        switch (x.t) {
          case 'text': return <span key={i}>{x.s}</span>;
          case 'strong': return <strong key={i}>{x.s}</strong>;
          case 'em': return <em key={i}>{x.s}</em>;
          case 'code': return <code key={i}>{x.s}</code>;
          case 'math': return <Tex key={i} latex={x.tex} />;
        }
      })}
    </>
  );
}

export function DocView({ blocks, empty = 'Nothing yet.' }: { blocks: DocBlock[]; empty?: string }) {
  if (!blocks.length) return <p className="empty">{empty}</p>;
  return (
    <div className="docview">
      {blocks.map((b, i) => {
        switch (b.k) {
          case 'heading': {
            const H = (b.level === 1 ? 'h4' : b.level === 2 ? 'h4' : 'h5') as 'h4' | 'h5';
            return <H key={i}><Inlines xs={b.inlines} /></H>;
          }
          case 'para': return <p key={i}><Inlines xs={b.inlines} /></p>;
          case 'list': {
            const L = b.ordered ? 'ol' : 'ul';
            return <L key={i}>{b.items.map((it, j) => <li key={j}><Inlines xs={it} /></li>)}</L>;
          }
          case 'math': return <div key={i} className="node-math"><Tex latex={b.tex} display label={b.alt} /></div>;
          case 'code': return <pre key={i} className="docview-code"><code>{b.text}</code></pre>;
          case 'table':
            return (
              <div key={i} className="table-wrap">
                <table className="var-table">
                  {b.caption && <caption>{b.caption}</caption>}
                  <thead><tr>{b.header.map((c, j) => <th key={j} scope="col"><Inlines xs={c} /></th>)}</tr></thead>
                  <tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => (k === 0 ? <th key={k} scope="row"><Inlines xs={c} /></th> : <td key={k}><Inlines xs={c} /></td>))}</tr>)}</tbody>
                </table>
              </div>
            );
          case 'image': {
            const uri = imageUri(b);
            return uri ? <img key={i} className="docview-img" src={uri} alt={b.alt} /> : <p key={i}>Figure: {b.alt}</p>;
          }
        }
      })}
    </div>
  );
}
