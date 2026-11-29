// Renderers for the code demo (build-spec M7): the algorithm in the student's words, the
// pseudocode and Python as numbered lists, and the flowchart drawn from its scene graph.
// Suspicious lines are marked with a flag, a rank and a word, never by colour alone.

import { AirNode, Check } from '../core/air/types';
import { AlgorithmPayload, CodeLine, FlowPayload, RawPayload, TextPayload, TYPES } from '../demos/codeTypes';
import { CodeDoc, behaviourOf, docFromNodes, hasUnread, locate, suspectLines, unreadOf } from '../demos/code';
import { allStmts, describeScene, sceneSvgInner } from '../demos/codeRender';
import { TestRun, describeTest } from '../demos/codeRun';
import { FeatureStatus } from './PhysicsViews';

export const isCodeNode = (n: AirNode) => n.type.startsWith('code.');

/** Proven / Proposed / Experimental, as the blueprint tags them. */
export function codeStatus(node: AirNode): FeatureStatus | undefined {
  switch (node.type) {
    case TYPES.algorithm:
      return 'Experimental'; // rule-based English-to-IR parsing; interpreter is a Python subset
    case TYPES.pseudocode:
    case TYPES.python:
    case TYPES.flowchart:
      return 'Proposed';
    default:
      return undefined;
  }
}

interface Flags {
  suspects: Map<string, number>; // statement id -> rank (1 = most suspicious)
  where: Set<string>; // "Python line 9", "pseudocode line 9", "flowchart box 4" named by a structure conflict
}
function flagsOf(checks: Check[]): Flags {
  const suspects = new Map<string, number>();
  const where = new Set<string>();
  for (const c of checks) {
    if (c.checker.startsWith('code.localise')) (c.where ?? []).forEach((w, i) => { const m = w.match(/\/stmt\/(s\d+)$/); if (m) suspects.set(m[1], i + 1); });
    if (c.checker.startsWith('code.cfg-compare') && c.verdict === 'conflict') (c.where ?? []).forEach((w) => where.add(w));
  }
  return { suspects, where };
}
const rankWord = (r: number) => (r === 1 ? 'most suspicious' : 'also suspicious');

function Lines({ node, lines, view, flags, doc }: { node: AirNode; lines: CodeLine[]; view: 'pseudocode' | 'Python'; flags: Flags; doc?: CodeDoc }) {
  void doc;
  return (
    <ol className="code-lines" aria-label={`${view}, ${lines.length} lines`}>
      {lines.map((l) => {
        const rank = l.stmt && l.role !== 'else' ? flags.suspects.get(l.stmt) : undefined;
        const disagree = flags.where.has(`${view} line ${l.n}`);
        return (
          <li key={`${node.id}-${l.n}`} value={l.n} className={`${rank ? 'sus' : ''}${disagree ? ' disagree' : ''}`.trim() || undefined}>
            <span className="ln">{l.n}</span>
            <code>{l.text}</code>
            {rank && (
              <span className="sus-tag">
                <span aria-hidden="true">⚑ </span>
                {rankWord(rank)}
              </span>
            )}
            {disagree && (
              <span className="sus-tag disagree-tag">
                <span aria-hidden="true">⚠ </span>
                disagrees with another view
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

const MARK: Record<TestRun['outcome'], { icon: string; word: string }> = { pass: { icon: '✔', word: 'Passed' }, fail: { icon: '✖', word: 'Failed' }, budget: { icon: '○', word: 'Undecided' } };

function TestRow({ r }: { r: TestRun }) {
  const m = MARK[r.outcome];
  return (
    <tr className={`test-${r.outcome}`}>
      <th scope="row">{r.label === 'AI' ? 'AI' : 'student'}</th>
      <td>{describeTest(r)}{r.unsorted ? ' (not sorted)' : ''}</td>
      <td>{r.expected}</td>
      <td>{r.got}</td>
      <td>
        <span className={`verdict verdict-${r.outcome === 'pass' ? 'consistent' : r.outcome === 'fail' ? 'conflict' : 'unchecked'} small`}>
          <span aria-hidden="true">{m.icon}</span> {m.word}
        </span>
      </td>
    </tr>
  );
}
function TestTable({ runs, caption }: { runs: TestRun[]; caption: string }) {
  return (
    <div className="table-wrap">
      <table className="test-table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr><th scope="col">Whose</th><th scope="col">Input</th><th scope="col">Expected</th><th scope="col">Got</th><th scope="col">Result</th></tr>
        </thead>
        <tbody>{runs.map((r) => <TestRow key={r.id} r={r} />)}</tbody>
      </table>
    </div>
  );
}

function AlgorithmView({ node, doc, onCommand, onExport }: { node: AirNode; doc?: CodeDoc; onCommand: (c: string) => void; onExport: (f: 'python' | 'html') => void }) {
  const a = node.payload as AlgorithmPayload;
  const steps = allStmts(a.body);
  const ran = node.validation.checks.some((c) => c.checker.startsWith('code.tests')) && !!doc;
  const beh = ran && doc ? behaviourOf(doc) : undefined;
  const un = unreadOf(a);
  const sus = beh && beh.suspects.length && doc ? suspectLines(doc, beh) : undefined;
  return (
    <div className="code-alg">
      <p className="music-head">
        <strong>{a.title}</strong> · {a.params.length ? `inputs ${a.params.join(', ')}` : 'no inputs stated'} · function <code>{a.name}</code>
      </p>
      {hasUnread(a) && (
        <p className="raw" role="note">
          <span className="amber-tag">Incomplete</span> {un.length} sentence{un.length === 1 ? '' : 's'} could not be read and {un.length === 1 ? 'is' : 'are'} kept exactly as typed. Nothing was guessed and no step was added for you.
        </p>
      )}
      <h4 className="code-h">Your steps, in your words</h4>
      <ol className="steps" aria-label="The algorithm in your words">
        {steps.map((s, i) => {
          const loc = doc ? locate(s.id, a, doc.pseudo.payload.lines, doc.py.payload.lines, doc.flow.payload.scene) : undefined;
          return (
            <li key={s.id} className={s.k === 'raw' ? 'unread' : undefined} value={i + 1}>
              {s.k === 'raw' ? (
                <>
                  <span className="amber-tag">Kept as typed</span> “{s.text}”
                </>
              ) : (
                <>“{s.words}”</>
              )}
              {loc && (
                <span className="where">
                  {' '}
                  → {loc.pseudoLine ? `pseudocode line ${loc.pseudoLine}` : ''}
                  {loc.pyLine ? `, Python line ${loc.pyLine}` : ''}
                  {loc.box ? `, flowchart box ${loc.box}` : ''}
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {a.tests.length > 0 && (
        <>
          <h4 className="code-h">Your tests (labelled “student”)</h4>
          <ul className="steps" aria-label="Your tests">
            {a.tests.map((t) => (
              <li key={t.id}>
                “{t.words}” → {describeTest(t)}, expect {t.expect}
              </li>
            ))}
          </ul>
        </>
      )}
      {beh && beh.state === 'ran' && (
        <div className="code-tests" role="group" aria-label="Test results">
          <h4 className="code-h">Test results</h4>
          <p>
            {beh.pass} passed, {beh.fail} failed{beh.budget ? `, ${beh.budget} undecided` : ''} of {beh.runs.length}. <strong>Passing tests do not prove the algorithm is correct.</strong>
          </p>
          {beh.fail > 0 && <TestTable runs={beh.runs.filter((r) => r.outcome === 'fail')} caption="Failing tests" />}
          {beh.budget > 0 && <TestTable runs={beh.runs.filter((r) => r.outcome === 'budget')} caption="Undecided tests" />}
          <details>
            <summary>All {beh.runs.length} tests</summary>
            <TestTable runs={beh.runs} caption="All tests" />
          </details>
          <p className="fine">
            “AI” tests are generated by SCRIBE as check material. They are not part of your answer and are never exported. Their expected answers come from a plain linear search (the index of the target, or -1), on sorted lists with no repeats. The code is run by an in-browser interpreter of a Python subset: it is not CPython and not Pyodide.
          </p>
          {sus && (
            <div className="suspects" role="group" aria-label="Most suspicious steps (heuristic)">
              <h4 className="code-h"><span aria-hidden="true">⚑ </span>Most suspicious steps (heuristic, not the bug itself)</h4>
              <p>{sus.text}</p>
              {sus.question && <p className="check-question">{sus.question}</p>}
            </div>
          )}
        </div>
      )}
      <div className="music-actions" role="group" aria-label="Run and export">
        <button type="button" onClick={() => onCommand('run the tests')}>Run the tests</button>
        <button type="button" onClick={() => onExport('python')}>Export Python (.py)</button>
        <button type="button" onClick={() => onExport('html')}>Export HTML (all three views)</button>
      </div>
      <p className="fine">
        One algorithm, three views, derived from your words; edits change the algorithm and all three views follow. The structure check reads each view back from its own text and compares them: that shows the views agree, not that the algorithm is right. Voice: “run the tests”, “read line 4”, “change the loop condition to …”, “export Python”, “undo”.
      </p>
    </div>
  );
}

function FlowView({ node, flags }: { node: AirNode; flags: Flags }) {
  const p = node.payload as FlowPayload;
  const description = describeScene(p.scene, 'detailed');
  const flagged = new Set([...flags.suspects.keys()]);
  const conflict = new Set<number>();
  flags.where.forEach((w) => { const m = w.match(/^flowchart box (\d+)$/); if (m) conflict.add(+m[1]); });
  const inner = sceneSvgInner(p.scene, { flagged, conflict, idPrefix: node.id });
  const ranked = p.scene.nodes.filter((n) => n.stmt && flags.suspects.has(n.stmt));
  return (
    <figure className="flow">
      <svg viewBox={`0 0 ${p.scene.width} ${p.scene.height}`} role="img" aria-labelledby={`${node.id}-ft ${node.id}-fd`} className="flow-svg" style={{ maxWidth: p.scene.width }}>
        <title id={`${node.id}-ft`}>Flowchart</title>
        <desc id={`${node.id}-fd`}>{description}</desc>
        <g dangerouslySetInnerHTML={{ __html: inner }} />
      </svg>
      {ranked.length > 0 && (
        <p className="sus-note">
          <span aria-hidden="true">⚑ </span>
          Marked boxes (most suspicious, heuristic): {ranked.map((n) => `box ${n.n}`).join(', ')}.
        </p>
      )}
      <figcaption className="staff-desc">
        <strong>Text description:</strong> {description}
      </figcaption>
      <p className="fine">Drawn from the same steps as the pseudocode and the Python. Box numbers match the “flowchart box” numbers in the reports. Yes goes down or left, no goes right or around.</p>
    </figure>
  );
}

export function CodeBody({ node, nodes = [], allChecks = [], onCommand, onExport }: { node: AirNode; nodes?: AirNode[]; allChecks?: Check[]; onAnnounce?: (msg: string) => void; onCommand?: (c: string) => void; onExport?: (f: 'python' | 'html') => void }) {
  const doc = docFromNodes(nodes.length ? nodes : [node]);
  const flags = flagsOf(allChecks);
  const send = onCommand ?? (() => {});
  const exp = onExport ?? (() => {});
  switch (node.type) {
    case TYPES.algorithm:
      return <AlgorithmView node={node} doc={doc} onCommand={send} onExport={exp} />;
    case TYPES.pseudocode:
      return <Lines node={node} lines={(node.payload as TextPayload).lines} view="pseudocode" flags={flags} doc={doc} />;
    case TYPES.python:
      return <Lines node={node} lines={(node.payload as TextPayload).lines} view="Python" flags={flags} doc={doc} />;
    case TYPES.flowchart:
      return <FlowView node={node} flags={flags} />;
    case TYPES.raw:
      return (
        <p className="raw">
          <span className="amber-tag">Kept as typed</span> “{(node.payload as RawPayload).text}”
        </p>
      );
    default:
      return null;
  }
}
