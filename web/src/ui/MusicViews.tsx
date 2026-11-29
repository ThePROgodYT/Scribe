// Renderers for the music demo (build-spec M6): the swara list, the swara grid with
// anga markers, and the Western staff. The staff SVG has a role="img" and a
// structural text description generated from the same scene it draws.

import { useEffect, useState } from 'react';
import { AirNode, Check } from '../core/air/types';
import { PLAYBACK_LABEL, GridPayload, PiecePayload, RAGAS, StaffNote, StaffPayload, TALAS, ratNum, swaraLabel, describeStaff } from '../demos/music';
import { ExportFormat, downloadExport, isPlaying, playPiece, stopTones } from './musicActions';
import { FeatureStatus } from './PhysicsViews';

export const isMusicNode = (n: AirNode) => n.type.startsWith('music.');

/** Proven / Proposed / Experimental, as the blueprint tags them. */
export function musicStatus(node: AirNode): FeatureStatus | undefined {
  switch ((node.payload as { kind: string }).kind) {
    case 'piece':
      return 'Experimental'; // Carnatic swara encoding: octave placement, ascending/descending expansion, note-name mapping
    case 'grid':
    case 'staff':
      return 'Proposed'; // our own renderers; the Western staff concept is proven, this drawing code is not
    default:
      return undefined;
  }
}

/** Event ids named by a conflict, so both views can flag the same event. */
const flaggedEvents = (checks: Check[]) =>
  new Set(checks.flatMap((c) => (c.verdict === 'conflict' ? c.where ?? [] : [])).map((w) => w.match(/\/(e\d+)$/)?.[1]).filter((x): x is string => !!x));

function PieceView({ node, announce }: { node: AirNode; announce: (msg: string) => void }) {
  const p = node.payload as PiecePayload;
  const [on, setOn] = useState(false);
  useEffect(() => () => stopTones(), []);
  const raga = RAGAS[p.raga];
  const tala = TALAS[p.tala];
  const play = () => {
    if (isPlaying()) {
      stopTones();
      setOn(false);
      announce('Stopped.');
      return;
    }
    const ok = playPiece(p, () => setOn(false));
    setOn(ok);
    announce(ok ? `Playing ${p.events.length} notes as ${PLAYBACK_LABEL}.` : `This browser has no WebAudio, so nothing can be played (${PLAYBACK_LABEL}).`);
  };
  const save = (f: ExportFormat) => {
    const ok = downloadExport(p, f);
    announce(ok ? `${f === 'musicxml' ? 'MusicXML' : 'MIDI'} file saved.` : 'This browser cannot save files from here.');
  };
  return (
    <div className="music-piece">
      <p className="music-head">
        <strong>{p.title}</strong> · raga {raga.name} (melakarta {raga.melakarta}) · {tala.name} tala, {tala.aksharas} aksharas, {tala.angas.join(' + ')}
      </p>
      <ol className="swara-seq" aria-label="Swaras in order">
        {p.events.map((e, i) => (
          <li key={e.id} className={p.keep.includes(e.id) ? 'kept' : ''}>
            <span className="swara-n">{i + 1}</span>
            <span className="swara-name">{swaraLabel(e)}</span>
            {e.dur[0] !== e.dur[1] && <span className="swara-hold"> ×{ratNum(e.dur)}</span>}
          </li>
        ))}
      </ol>
      <div className="music-actions" role="group" aria-label="Playback and export">
        <button type="button" onClick={play} aria-label={on ? 'Stop playback' : `Play the piece, ${PLAYBACK_LABEL}`}>
          {on ? 'Stop' : 'Play'}
        </button>
        <button type="button" onClick={() => save('musicxml')}>Export MusicXML</button>
        <button type="button" onClick={() => save('midi')}>Export MIDI</button>
      </div>
      <p className="fine">
        Playback is {PLAYBACK_LABEL}: one sine tone per swara, no vibrato, no slides. Sa is taken as C so the staff has fixed pitches; that is an assumption, not a fact about the raga.
        The raga check is membership of the swaras in the scale only. Voice: “play the piece”, “stop”, “export MusicXML”, “export MIDI”.
      </p>
    </div>
  );
}

function GridView({ node, allChecks }: { node: AirNode; allChecks: Check[] }) {
  const p = node.payload as GridPayload;
  const flagged = flaggedEvents(allChecks);
  const { angas, angaNames } = p.tala;
  const starts = new Set(angas.map((_, i) => angas.slice(0, i).reduce((a, b) => a + b, 0)));
  return (
    <div className="table-wrap">
      <table className="swara-grid">
        <caption className="sr-only">
          Swara grid, {p.tala.name} tala: {p.tala.aksharas} aksharas per avartana, divided {angas.join(' plus ')}
        </caption>
        <thead>
          <tr>
            <td />
            {angas.map((len, i) => (
              <th key={i} scope="colgroup" colSpan={len} className="anga-start anga-head">
                {angaNames[i]} ({len})
              </th>
            ))}
          </tr>
          <tr>
            <td />
            {Array.from({ length: p.tala.aksharas }, (_, j) => (
              <th key={j} scope="col" className={starts.has(j) ? 'anga-start' : ''}>{j + 1}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {p.avartanas.map((a) => (
            <tr key={a.n}>
              <th scope="row">Avartana {a.n}</th>
              {a.cells.map((c, j) => {
                const flag = c.ids.some((id) => flagged.has(id));
                return (
                  <td key={j} className={`${starts.has(j) ? 'anga-start' : ''}${flag ? ' flag' : ''}`}>
                    {c.labels.length ? (
                      <>
                        {c.labels.join(' ')}
                        {flag && <span className="flag-mark"><span aria-hidden="true"> ⚠</span><span className="sr-only"> flagged</span></span>}
                      </>
                    ) : c.cont ? (
                      <span aria-label="held">,</span>
                    ) : (
                      <span aria-label="empty" className="empty-cell">·</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="fine">
        Derived from the swara events, never typed by hand. A comma means the swara before it is held. {p.avartanas.length} avartana{p.avartanas.length === 1 ? '' : 's'}.
      </p>
    </div>
  );
}

// ------------------------------------------------------------------ staff
const LETTER_POS: Record<string, number> = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };
const STEP = 3.5; // half a staff space, in SVG units
const SYSTEM_H = 118;
const BAR_W = 150;
const LEFT = 62;
const BARS_PER_SYSTEM = 4;
const posOf = (n: StaffNote) => n.octave * 7 + LETTER_POS[n.letter]; // E4 (the bottom line) = 30

function StaffSvg({ node, description, flagged }: { node: AirNode; description: string; flagged: Set<string> }) {
  const p = node.payload as StaffPayload;
  const systems = Math.ceil(p.bars / BARS_PER_SYSTEM);
  const W = LEFT + BARS_PER_SYSTEM * BAR_W + 10;
  const id = node.id;
  return (
    <svg viewBox={`0 0 ${W} ${systems * SYSTEM_H}`} role="img" aria-labelledby={`${id}-st ${id}-sd`} className="staff-svg">
      <title id={`${id}-st`}>Western staff, Sa = C</title>
      <desc id={`${id}-sd`}>{description}</desc>
      {Array.from({ length: systems }, (_, s) => {
        const bottom = s * SYSTEM_H + 78; // y of the bottom line (E4)
        const y = (pos: number) => bottom - (pos - 30) * STEP;
        const bars = Math.min(BARS_PER_SYSTEM, p.bars - s * BARS_PER_SYSTEM);
        const notes = p.notes.filter((n) => n.bar > s * BARS_PER_SYSTEM && n.bar <= s * BARS_PER_SYSTEM + bars);
        return (
          <g key={s}>
            {[0, 1, 2, 3, 4].map((l) => (
              <line key={l} x1={8} x2={LEFT + bars * BAR_W} y1={bottom - l * 2 * STEP} y2={bottom - l * 2 * STEP} className="staff-line" />
            ))}
            <line x1={8} x2={8} y1={bottom} y2={bottom - 8 * STEP} className="staff-bar" />
            <text x={12} y={bottom + 6} className="staff-clef" aria-hidden="true">𝄞</text>
            {s === 0 && (
              <g aria-hidden="true" className="staff-time">
                <text x={44} y={bottom - 4 * STEP - 3}>4</text>
                <text x={44} y={bottom - 1}>4</text>
              </g>
            )}
            {Array.from({ length: bars }, (_, b) => {
              const x = LEFT + (b + 1) * BAR_W;
              return <line key={b} x1={x} x2={x} y1={bottom} y2={bottom - 8 * STEP} className={`staff-bar${s * BARS_PER_SYSTEM + b + 1 === p.bars ? ' final' : ''}`} />;
            })}
            {notes.map((n) => {
              const pos = posOf(n);
              const x = LEFT + ((n.bar - 1) % BARS_PER_SYSTEM) * BAR_W + 22 + (ratNum(n.at) / 4) * (BAR_W - 40);
              const cy = y(pos);
              const dur = ratNum(n.dur);
              const open = dur >= 2;
              const up = pos < 34;
              const ledgers: number[] = [];
              for (let l = 28; l >= pos; l -= 2) ledgers.push(l);
              for (let l = 40; l <= pos; l += 2) ledgers.push(l);
              const flag = flagged.has(n.id);
              const dotted = [3, 1.5, 0.75].includes(dur);
              return (
                <g key={n.id} className={`staff-note${flag ? ' flag' : ''}`}>
                  {ledgers.map((l) => (
                    <line key={l} x1={x - 9} x2={x + 9} y1={y(l)} y2={y(l)} className="staff-line" />
                  ))}
                  {n.acc && (
                    <text x={x - 17} y={cy + 5} className="staff-acc" aria-hidden="true">{n.acc === '#' ? '♯' : '♭'}</text>
                  )}
                  <ellipse cx={x} cy={cy} rx={5.4} ry={3.9} transform={`rotate(-20 ${x} ${cy})`} className={open ? 'head open' : 'head'} />
                  {dur < 4 && <line x1={up ? x + 5 : x - 5} x2={up ? x + 5 : x - 5} y1={cy} y2={up ? cy - 26 : cy + 26} className="staff-stem" />}
                  {dotted && <circle cx={x + 10} cy={cy - (pos % 2 === 0 ? 3 : 0)} r={1.6} className="staff-dot" />}
                  {n.tiedOver && <path d={`M ${x + 6} ${cy + 8} q 16 9 34 0`} className="staff-tie" />}
                  <text x={x} y={bottom + 34} textAnchor="middle" className="staff-sw">{n.sw}{flag ? ' ⚠' : ''}</text>
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}

function StaffView({ node, allChecks }: { node: AirNode; allChecks: Check[] }) {
  const p = node.payload as StaffPayload;
  const description = describeStaff(p, 'brief');
  return (
    <figure className="staff">
      <StaffSvg node={node} description={description} flagged={flaggedEvents(allChecks)} />
      <figcaption className="staff-desc">
        <strong>Text description:</strong> {description}
      </figcaption>
      <p className="fine">
        Derived from the swara events (Sa = C, an assumption). One akshara is drawn as one quarter note, so an avartana is two 4/4 bars. The swara under each note is the event it comes from.
      </p>
    </figure>
  );
}

export function MusicBody({ node, allChecks = [], onAnnounce }: { node: AirNode; allChecks?: Check[]; onAnnounce?: (msg: string) => void }) {
  const announce = onAnnounce ?? (() => {});
  switch ((node.payload as { kind: string }).kind) {
    case 'piece':
      return <PieceView node={node} announce={announce} />;
    case 'grid':
      return <GridView node={node} allChecks={allChecks} />;
    case 'staff':
      return <StaffView node={node} allChecks={allChecks} />;
    case 'raw':
      return (
        <p className="raw">
          <span className="amber-tag">Kept as typed</span> “{(node.payload as { text: string }).text}”
        </p>
      );
    default:
      return null;
  }
}
