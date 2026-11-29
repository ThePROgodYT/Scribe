// Runs 001_init.sql on an in-process Postgres (PGlite) and tries to break it.
//   cd supabase/tests && npm ci && npm test        (or: make sql-test)
//
// PGlite is real Postgres compiled to WebAssembly, so triggers, RLS, roles and sha256 are Postgres's own. It is
// NOT Supabase: the `auth` schema and the roles below are a stand-in, and there is one connection, so lock
// behaviour between concurrent writers is not exercised.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const db = new PGlite();
const q = async (sql, args) => (await db.query(sql, args)).rows;
let passed = 0;
const ok = (cond, what) => {
  assert.ok(cond, what);
  passed++;
};
const refuses = async (what, re, run) => {
  try {
    await run();
  } catch (e) {
    assert.match(e.message, re, `${what}: ${e.message}`);
    passed++;
    return;
  }
  assert.fail(`${what}: was allowed`);
};

await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  grant usage on schema auth to public; grant execute on function auth.uid() to public;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role; -- as Supabase does
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`);
await db.exec(read('../migrations/001_init.sql'));
passed++;

const [S1, S2, EX, EX2] = [1, 2, 3, 4].map((n) => `00000000-0000-0000-0000-00000000000${n}`);
const INST = '10000000-0000-0000-0000-000000000001';
const INST2 = '10000000-0000-0000-0000-000000000002';
await db.exec(`
  insert into auth.users values ('${S1}'), ('${S2}'), ('${EX}'), ('${EX2}');
  insert into institutions (id, name) values ('${INST}', 'A'), ('${INST2}', 'B');
  insert into profiles (id, role, institution_id, is_minor) values
    ('${S1}','student','${INST}',false), ('${S2}','student','${INST}',false), ('${EX}','examiner','${INST}',false), ('${EX2}','examiner','${INST2}',false);
`);
/** Run as a signed-in user, then go back to the owner. */
const as = async (uid, run, role = 'authenticated') => {
  await db.exec(`select set_config('test.uid', '${uid ?? ''}', false); set role ${role};`);
  try {
    return await run();
  } finally {
    await db.exec(`reset role; select set_config('test.uid', '', false);`);
  }
};

const exam = (await q(`insert into exams (institution_id, title, policy) values ($1, 'E', '{}') returning id`, [INST]))[0].id;
const session = (await q(`insert into exam_sessions (exam_id, candidate_id, mode) values ($1, $2, 'scribe') returning id`, [exam, S1]))[0].id;
const examDoc = (await q(`insert into documents (owner_id, mode, exam_session_id, question_id) values ($1, 'scribe', $2, 'q1') returning id`, [S1, session]))[0].id;
const prac = (await as(S1, () => q(`insert into documents (owner_id, mode) values ($1, 'practice') returning id`, [S1])))[0].id;
const status = (s) => q(`update exam_sessions set status = $2 where id = $1`, [session, s]);
const say = (doc, text, seq) => q(`select * from append_utterance($1, $2, $3)`, [doc, text, seq]);

// --------------------------------------------------------------------- every table has RLS, and anon has nothing
const tables = (await q(`select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'`));
ok(tables.length === 23 && tables.every((t) => t.relrowsecurity), `RLS on all ${tables.length} tables`);
for (const t of tables) await refuses(`anon reads ${t.relname}`, /permission denied/, () => as(null, () => q(`select * from public.${t.relname}`), 'anon'));
for (const t of ['utterances', 'ops', 'integrity_events', 'exam_sessions', 'nodes', 'validations', 'revoked_policy_tokens'])
  await refuses(`a student writes ${t}`, /permission denied/, () => as(S1, () => q(`delete from public.${t}`)));
await refuses('anon appends', /permission denied/, () => as(null, () => say(prac, 'x', 1), 'anon'));

// --------------------------------------------------------------------- hashes are those of the TypeScript core
const chains = JSON.parse(read('../../fixtures/parity/chains.json'));
let checked = 0;
for (const e of chains.ledger) {
  if (/[\u0000]/.test(e.text) || !e.text.isWellFormed()) continue; // Postgres text cannot hold these
  const [{ h }] = await q(`select encode(app_private.ledger_hash(decode($1,'hex'), $2, $3, $4, $5, $6, $7), 'hex') h`, [e.prevHash, e.seq, e.ts, e.layer, e.source, e.kind, e.text]);
  assert.equal(h, e.hash, JSON.stringify(e.text));
  checked++;
}
ok(checked >= 15, `ledger hashes agree (${checked})`);

// --------------------------------------------------------------------- sessions and documents
await refuses('skip approval', /not a legal step/, () => status('live'));
await status('questions_approved');
await refuses('words before the start', /policy_forbidden/, () => as(S1, () => say(examDoc, 'early', 1)));
await status('live');
await refuses('back to draft', /not a legal step/, () => status('draft'));
await refuses('mode of a session', /immutable/, () => q(`update exam_sessions set mode = 'assessment' where id = $1`, [session]));
await refuses('compensatory time while live', /immutable/, () => q(`update exam_sessions set compensatory_minutes = 99 where id = $1`, [session]));
await refuses('delete a session', /immutable/, () => q(`delete from exam_sessions where id = $1`, [session]));
await refuses('mode of a document', /immutable|check/, () => q(`update documents set mode = 'practice' where id = $1`, [examDoc]));
await refuses('mode and session of a document', /immutable/, () => q(`update documents set mode = 'practice', exam_session_id = null, question_id = null where id = $1`, [examDoc]));
await refuses('delete an exam document', /immutable/, () => q(`delete from documents where id = $1`, [examDoc]));
await refuses('an exam document of another mode', /immutable/, () => q(`insert into documents (owner_id, mode, exam_session_id, question_id) values ($1,'assessment',$2,'q2')`, [S1, session]));
await refuses('a student makes an exam document', /row-level security|policy/, () => as(S1, () => q(`insert into documents (owner_id, mode, exam_session_id, question_id) values ($1,'scribe',$2,'q2')`, [S1, session])));
await refuses('a student makes a document for someone else', /row-level security/, () => as(S1, () => q(`insert into documents (owner_id, mode) values ($1,'practice')`, [S2])));
await refuses('a student becomes an examiner', /permission denied/, () => as(S1, () => q(`update profiles set role = 'examiner' where id = $1`, [S1])));
await refuses('truncate documents', /append_only|cannot truncate/, () => q('truncate documents cascade'));

// --------------------------------------------------------------------- utterances
const u1 = (await as(S1, () => say(examDoc, 'x வர்க்கம்', 1)))[0];
ok((await as(S1, () => say(examDoc, 'x வர்க்கம்', 1)))[0].seq === u1.seq, 'a retry is the same row');
await refuses('other words under the same client_seq', /validation_error/, () => as(S1, () => say(examDoc, 'other', 1)));
await as(S1, () => say(examDoc, 'இரண்டு', 2));
await as(S1, () => say(prac, 'practice words', 1));
await refuses('another student appends', /policy_forbidden/, () => as(S2, () => say(examDoc, 'x', 3)));
await refuses('the examiner appends', /policy_forbidden/, () => as(EX, () => say(examDoc, 'x', 3)));
await refuses('NUL', /./, () => as(S1, () => say(prac, 'a\u0000b', 9)));
for (const who of ['postgres', 'service_role']) {
  const go = (sql) => (who === 'postgres' ? q(sql) : as(null, () => q(sql), who));
  for (const t of ['utterances', 'ops', 'integrity_events']) {
    if (t === 'utterances') {
      await refuses(`${who} updates ${t}`, /append_only/, () => go(`update ${t} set text = 'forged'`));
      await refuses(`${who} deletes ${t}`, /append_only/, () => go(`delete from ${t}`));
      await refuses(`${who} upserts ${t}`, /append_only/, () => go(`insert into utterances select * from utterances on conflict (id) do update set text = 'forged'`));
    }
    await refuses(`${who} truncates ${t}`, /append_only|permission denied|cannot truncate/, () => go(`truncate ${t} cascade`));
  }
  await refuses(`${who} forges the next entry`, /append_only/, () =>
    go(`insert into utterances (document_id, seq, ts_ms, input_layer, input_source, kind, text, prev_hash, hash)
        select document_id, seq + 1, 1, 'L1', 'k', 'dictation', 'forged', hash, hash from utterances where document_id = '${examDoc}' and seq = 2`));
}

// --------------------------------------------------------------------- ops and the exam guard
const heads = async (doc) => (await q(`select seq, encode(hash,'hex') h from ops where document_id = $1 order by seq desc limit 1`, [doc]))[0] ?? { seq: 0, h: '0'.repeat(64) };
const body = async (doc, over = {}) => {
  const h = await heads(doc);
  return JSON.stringify({ kind: 'move', target: 'n_a', after: 'a2', before: 'a1', transform: 'T0', actor: 'student', group: Number(h.seq) + 1, seq: Number(h.seq) + 1, prevHash: h.h, ts: 1,
    inverse: { kind: 'move', target: 'n_a', after: 'a1', transform: 'T0', actor: 'student' }, ...over });
};
const op = async (doc, key, over, base) => {
  const h = await heads(doc);
  return q(`select * from append_op($1, $2, $3, $4)`, [doc, base ?? h.seq, await body(doc, over), key]);
};
for (const doc of [examDoc, prac]) ok((await as(S1, () => op(doc, 'k1')))[0].hash, 'an allowed op');
const INV = (t) => ({ kind: 'move', target: 'n_a', after: 'a1', transform: t, actor: 'student' });
for (const [name, over] of Object.entries({
  T2: { transform: 'T2' }, T3: { transform: 'T3' }, T4: { transform: 'T4' }, 'AI proposal': { actor: 'ai_proposal' }, 'inverse T4': { inverse: INV('T4') }, 'node T3': { node: { source: { transform: 'T3' } } }, 'node without a class': { node: {} },
})) {
  await refuses(`exam op ${name}`, /exam_guard/, () => as(S1, () => op(examDoc, name, over)));
  const [b, h] = [await body(examDoc, over), await heads(examDoc)];
  await refuses(`raw exam op ${name}`, /exam_guard/, () =>
    q(`insert into ops (document_id, seq, grp, actor_kind, kind, target_node, before, after, inverse, transform_class, body, prev_hash, hash)
       select $1, (j->>'seq')::bigint, (j->>'group')::bigint, j->>'actor', j->>'kind', j->>'target', j->'before', j->'after', j->'inverse', j->>'transform', $2::text, decode($3,'hex'), app_private.body_hash($2::text)
       from (select $2::text::jsonb j) x`, [examDoc, b, h.h]));
}
{
  const [b, h] = [await body(examDoc, { transform: 'T4' }), await heads(examDoc)];
  await refuses('a T4 body under a T0 column', /exam_guard|append_only/, () =>
    q(`insert into ops (document_id, seq, grp, actor_kind, kind, target_node, before, after, inverse, transform_class, body, prev_hash, hash)
       select $1, (j->>'seq')::bigint, (j->>'group')::bigint, j->>'actor', j->>'kind', j->>'target', j->'before', j->'after', j->'inverse', 'T0', $2::text, decode($3,'hex'), app_private.body_hash($2::text)
       from (select $2::text::jsonb j) x`, [examDoc, b, h.h]));
}
await refuses('an examiner op', /policy_forbidden/, () => as(S1, () => op(prac, 'ex', { actor: 'examiner' })));
ok((await as(S1, () => op(prac, 'k2', { transform: 'T4', actor: 'ai_proposal' })))[0], 'practice keeps its proposals');
await refuses('a stale base', /stale_base/, () => as(S1, () => op(prac, 'k3', {}, 0)));
await refuses('a wrong seq in the body', /append_only/, () => as(S1, () => op(prac, 'k4', { seq: 9 })));
await refuses('a wrong prevHash in the body', /append_only/, () => as(S1, () => op(prac, 'k5', { prevHash: '0'.repeat(64) })));
{
  const before = (await heads(prac)).seq;
  const b = await body(prac);
  const send = (text) => as(S1, () => q(`select * from append_op($1, $2, $3, 'idem')`, [prac, before, text]));
  const a = (await send(b))[0];
  ok((await send(b))[0].id === a.id, 'a retried op is the same row');
  await refuses('another op under the same key', /validation_error/, () => send(b.replace('a2', 'a3')));
}
for (const t of ['ops']) {
  await refuses(`update ${t}`, /append_only/, () => q(`update ${t} set status = 'undone'`));
  await refuses(`delete ${t}`, /append_only/, () => q(`delete from ${t}`));
}
// the ops of the TypeScript fixture append byte for byte
{
  const doc = (await as(S1, () => q(`insert into documents (owner_id, mode) values ($1, 'practice') returning id`, [S1])))[0].id;
  const canonical = (x) => x === null || typeof x !== 'object' ? JSON.stringify(x) : Array.isArray(x) ? `[${x.map(canonical).join(',')}]` : `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${canonical(x[k])}`).join(',')}}`;
  for (const { hash, ...rest } of chains.ops) {
    const r = (await as(S1, () => q(`select encode(hash,'hex') h from append_op($1, $2, $3, $4)`, [doc, rest.seq - 1, canonical(rest), `t${rest.seq}`])))[0];
    assert.equal(r.h, hash);
  }
  ok(chains.ops.length >= 10, 'the op chain is byte-identical');
}

// --------------------------------------------------------------------- reading
const count = (uid, sql) => as(uid, async () => Number((await q(sql))[0].n));
const inExam = (t) => `select count(*) n from ${t} where document_id = '${examDoc}'`;
ok((await count(S1, inExam('utterances'))) === 2, 'the candidate reads their live exam');
ok((await count(S2, inExam('utterances'))) === 0, 'another student does not');
ok((await count(EX, inExam('utterances'))) === 2, 'the examiner of the institution reads it');
ok((await count(EX2, inExam('utterances'))) === 0, 'an examiner elsewhere does not');
ok((await count(EX, `select count(*) n from utterances where document_id = '${prac}'`)) === 0, 'the examiner does not read practice work');
ok((await count(EX, `select count(*) n from exam_sessions`)) === 1 && (await count(EX2, `select count(*) n from exam_sessions`)) === 0, 'sessions by institution');
await refuses('anyone reads revocations', /permission denied/, () => as(EX, () => q('select * from revoked_policy_tokens')));

// --------------------------------------------------------------------- session log
const logBody = (seq, prev, kind = 'focus_lost') => JSON.stringify({ actor: 'system', data: { detail: 'tab' }, elapsed: 1, kind, prevHash: prev, seq, ts: 1 });
const putLog = (seq, prev, text, kind = 'focus_lost') =>
  q(`insert into integrity_events (session_id, seq, kind, detail, body, prev_hash, hash) values ($1,$2,$3,'{"detail":"tab"}',$4,decode($5,'hex'),app_private.body_hash($4)) returning encode(hash,'hex') h`, [session, seq, kind, text, prev]);
const Z = '0'.repeat(64);
const l1 = (await putLog(1, Z, logBody(1, Z)))[0].h;
await refuses('a gap in the session log', /append_only/, () => putLog(3, l1, logBody(3, l1)));
await refuses('a fork in the session log', /append_only/, () => putLog(1, Z, logBody(1, Z)));
await refuses('a kind that is not the hashed one', /append_only/, () => putLog(2, l1, logBody(2, l1), 'submit'));
for (const sql of ['update integrity_events set kind = kind', 'delete from integrity_events']) await refuses(sql, /append_only/, () => q(sql));
ok((await count(S1, 'select count(*) n from integrity_events')) === 0 && (await count(EX, 'select count(*) n from integrity_events')) === 1, 'only the examiner reads the session log');

// --------------------------------------------------------------------- practice-only features
await refuses('oral defence in an exam', /policy_forbidden/, () => q(`insert into defence_turns (document_id, question) values ($1, 'why?')`, [examDoc]));
const concept = (await q(`insert into concepts (key) values ('c') returning id`))[0].id;
await refuses('knowledge graph from an exam', /policy_forbidden/, () => q(`insert into evidence_events (user_id, concept_id, kind, source_document) values ($1,$2,'explained',$3)`, [S1, concept, examDoc]));
await q(`insert into evidence_events (user_id, concept_id, kind, source_document) values ($1,$2,'explained',$3)`, [S1, concept, prac]);
await q(`insert into nodes (id, document_id, order_key, type, schema, payload, version) values ('n_a', $1, 'a1', 't', 's', '{}', 1)`, [prac]);
await refuses('a timeout that passes', /check constraint/, () =>
  q(`insert into validations (document_id, node_id, node_version, checker, checker_version, verdict, detail) values ($1,'n_a',1,'c','1','verified','{"code":"checker_timeout"}')`, [prac]));

// --------------------------------------------------------------------- closing
await status('paused');
await refuses('words while paused', /policy_forbidden/, () => as(S1, () => say(examDoc, 'late', 7)));
await refuses('raw words while paused', /session_closed/, () =>
  q(`insert into utterances (document_id, seq, ts_ms, input_layer, input_source, kind, text, prev_hash, hash)
     select document_id, 3, 1, 'L1', 'k', 'dictation', 'x', hash, app_private.ledger_hash(hash, 3, 1, 'L1', 'k', 'dictation', 'x') from utterances where document_id = $1 and seq = 2`, [examDoc]));
await status('live');
await status('submitted');
ok((await count(S1, inExam('utterances'))) === 0, 'after submission the candidate no longer reads the exam');
await status('signed_off');
await refuses('reopen a signed-off session', /immutable/, () => status('live'));
await refuses('log after sign-off', /append_only/, () => putLog(2, l1, logBody(2, l1)));

// --------------------------------------------------------------------- erasure of practice work
await refuses('another student deletes it', /was allowed|./, async () => {
  await as(S2, () => q(`delete from documents where id = $1`, [prac]));
  ok((await q(`select 1 from documents where id = $1`, [prac])).length === 1, 'RLS hides it, so nothing is deleted');
  throw new Error('nothing deleted');
});
await as(S1, () => q(`delete from documents where id = $1`, [prac]));
for (const t of ['utterances', 'ops', 'nodes']) ok((await q(`select 1 from ${t} where document_id = $1`, [prac])).length === 0, `erasure reaches ${t}`);
ok((await q(`select 1 from evidence_events where source_document = $1`, [prac])).length === 0, 'erasure reaches evidence');
ok((await q(`select 1 from utterances where document_id = $1`, [examDoc])).length === 2, 'the exam record is kept');

const [{ version }] = await q('select version()');
console.log(`001_init.sql: ${passed} checks passed on ${version.split(' on ')[0]} (PGlite), with a stand-in auth schema`);
await db.close();
