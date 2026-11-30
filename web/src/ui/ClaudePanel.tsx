// "Ask Claude to read this" under words SCRIBE kept as typed (practice mode, maths). Every button says what a voice
// command says, so the two cannot differ. Nothing here sends anything: the question comes first, then the engine's request.

import { useEffect, useRef } from 'react';
import type { Engine } from '../core/engine';
import type { AirNode } from '../core/air/types';
import { ordinalWord } from '../core/edit';
import { toLatex } from '../core/math/print';
import { StatusTag } from './PhysicsViews';
import { Tex } from './Tex';

export function ClaudePanel({ engine, node, onSay }: { engine: Engine; node: AirNode; onSay: (text: string, asCommand: boolean) => void }) {
  const panel = useRef<HTMLDivElement>(null);
  const now = engine.reading;
  const mine = now?.node === node.id ? now : undefined;
  const state = mine?.state;
  const was = useRef(state);
  useEffect(() => {
    // the pressed button is gone: keep the keyboard where it was, at the question that replaced it
    if (was.current !== state && (document.activeElement === document.body || panel.current?.contains(document.activeElement))) panel.current?.focus();
    was.current = state;
  }, [state]);
  if (!mine && !engine.canAskClaude(node)) return null;
  const noticeId = `claude-${node.id}`;
  return (
    <div className="claude" ref={panel} tabIndex={-1} role="group" aria-label="Reading by Claude, an AI">
      {!mine && (
        <>
          <button type="button" aria-describedby={noticeId} onClick={() => onSay(`ask Claude to read ${engine.handleOf(node)}`, true)}>Ask Claude to read this</button> <StatusTag s="Experimental" />
          <p className="fine" id={noticeId}>Optional, practice only. If you say yes, these words go to {engine.readingService} and on to Anthropic. Nothing is sent before that.</p>
        </>
      )}
      {state === 'confirm' && (
        <>
          <p className="clarify-q">{engine.pendingConfirm!.say}</p>
          <div className="clarify-options">
            <button type="button" onClick={() => onSay('yes', false)}>Yes, send these words</button>
            <button type="button" onClick={() => onSay('no', false)}>No, send nothing</button>
          </div>
        </>
      )}
      {state === 'waiting' && (
        <div className="clarify-options">
          <span>Waiting for Claude.</span>
          <button type="button" onClick={() => onSay('cancel', false)}>Cancel</button>
        </div>
      )}
      {mine?.state === 'choose' && (
        <>
          <p className="clarify-q">Claude, an AI, suggests {mine.readings.length === 1 ? 'one reading' : `${mine.readings.length} readings`}. Which did you say? Nothing is used until you pick.</p>
          <div className="clarify-options">
            {mine.readings.map((r, i) => (
              <button key={i} type="button" aria-label={`${ordinalWord(i + 1)}: ${r.label}`} onClick={() => onSay(ordinalWord(i + 1), false)}>
                <span className="opt-num">{ordinalWord(i + 1)}:</span> <Tex latex={toLatex(r.ast)} /> <span className="claude-spoken">{r.label}</span>
              </button>
            ))}
            <button type="button" onClick={() => onSay('none of these', false)}>None of these: keep my words as typed</button>
          </div>
          <p className="fine">AI proposal (T4), not checked{mine.model ? `, from ${mine.model}` : ''}. A reading you pick stays marked as AI.</p>
        </>
      )}
    </div>
  );
}
