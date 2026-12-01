"""Exams of accounts, and what they close for the account that sits one.

scribe_exam signs in by itself, owns nothing and belongs to no role, and no role of SCRIBE belongs to it. It alone reads and writes exams, under
row security: an examiner's own exams, and the one exam a candidate was bound to by a code. What must not depend on the process that serves
requests is in triggers and checks: the steps of a sitting and whose they are, the next row of a chain and nothing else, T0 and T1 by the
student or the system only, no verdict, and the lock on the account from the start of a sitting until it was submitted or closed.

exam_locks has one row for each account that sits an exam. Only an exam's own change of state makes or removes it. A sitting is over 24 hours
after its start, whatever happened, so that nobody is locked out of their own work for good.

Revision ID: 0005
"""
from alembic import op

from app.api_v1.rls import exam_table, shut_in_exam

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None

ME = "scribe.current_user_id()"
TIMES = """created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1"""

CHECK_ROLE = """
do $$
declare r pg_catalog.pg_roles;
begin
  select * into r from pg_catalog.pg_roles where rolname = 'scribe_exam';
  if not found then
    raise exception 'the role scribe_exam does not exist: run the bootstrap again, or supabase/setup/004_scribe_exam.sql, first';
  end if;
  if r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication or current_user = 'scribe_exam'
     or exists (select 1 from pg_catalog.pg_auth_members m where m.member = r.oid)
     or exists (select 1 from pg_catalog.pg_auth_members m join pg_catalog.pg_roles u on u.oid = m.member
                where m.roleid = r.oid and u.rolname in ('scribe_app', 'scribe_owner', 'scribe_compiler', 'scribe_eraser')) then
    raise exception 'the role scribe_exam could get around row security, or another role of SCRIBE could act as it';
  end if;
end $$
"""

# Written by the administrator's command only (as scribe_owner): no role that serves requests can write it.
EXAMINERS = f"""
create table scribe.examiners (
  user_id uuid not null constraint examiners_user_id_fkey references scribe.users (id),
  revoked_at timestamptz,
  {TIMES},
  constraint examiners_pkey primary key (user_id)
)
"""

# data: the ExamSession of app/trust/exam.py. candidate_name: what the examiner calls the candidate on the paper; nothing of the account.
EXAMS = f"""
create table scribe.exams (
  id uuid not null default gen_random_uuid(),
  examiner_id uuid not null constraint exams_examiner_id_fkey references scribe.users (id),
  candidate_id uuid constraint exams_candidate_id_fkey references scribe.users (id),
  mode text not null constraint exams_mode_check check (mode in ('scribe', 'assessment')),
  state text not null default 'draft' constraint exams_state_check check (state in ('draft', 'questions_approved', 'live', 'paused', 'time_up', 'submitted', 'signed_off', 'closed')),
  candidate_name text not null default '' constraint exams_candidate_name_check check (char_length(candidate_name) <= 200),
  data jsonb not null constraint exams_data_check check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 2097152),
  create_key text not null constraint exams_create_key_check check (char_length(create_key) <= 128),
  request_hash text not null,
  ready_at timestamptz,
  started_at timestamptz,
  {TIMES},
  constraint exams_pkey primary key (examiner_id, id),
  constraint exams_create_key_key unique (examiner_id, create_key),
  constraint exams_candidate_key unique (examiner_id, id, candidate_id),
  constraint exams_parties_check check (examiner_id <> candidate_id),
  constraint exams_sat_check check (state in ('draft', 'questions_approved', 'closed') or (candidate_id is not null and started_at is not null))
)
"""

INVITES = """
create table scribe.exam_invites (
  examiner_id uuid not null,
  exam_id uuid not null,
  code_hash text not null constraint exam_invites_code_hash_check check (code_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid,
  constraint exam_invites_pkey primary key (examiner_id, exam_id),
  constraint exam_invites_code_hash_key unique (code_hash),
  constraint exam_invites_exam_fkey foreign key (examiner_id, exam_id) references scribe.exams (examiner_id, id)
)
"""

LOCKS = """
create table scribe.exam_locks (
  user_id uuid not null constraint exam_locks_user_id_fkey references scribe.users (id),
  examiner_id uuid not null,
  exam_id uuid not null,
  until timestamptz not null,
  constraint exam_locks_pkey primary key (user_id),
  constraint exam_locks_exam_fkey foreign key (examiner_id, exam_id, user_id) references scribe.exams (examiner_id, id, candidate_id)
)
"""

LOG = """
create table scribe.exam_log (
  examiner_id uuid not null,
  exam_id uuid not null,
  seq integer not null,
  entry jsonb not null,
  prev_hash text not null constraint exam_log_prev_hash_check check (prev_hash ~ '^[0-9a-f]{64}$'),
  hash text not null constraint exam_log_hash_check check (hash ~ '^[0-9a-f]{64}$'),
  constraint exam_log_pkey primary key (examiner_id, exam_id, seq),
  constraint exam_log_exam_fkey foreign key (examiner_id, exam_id) references scribe.exams (examiner_id, id),
  constraint exam_log_entry_check check (coalesce(entry ->> 'hash' = hash and entry ->> 'prevHash' = prev_hash and (entry ->> 'seq')::integer = seq
    and entry ->> 'actor' in ('candidate', 'examiner', 'system'), false))
)
"""


def _answer(table: str, columns: str, key: str = "question_id, seq") -> str:
    """Rows of one candidate's answer to one question. The key to the exam names the candidate too."""
    return f"""
create table scribe.{table} (
  examiner_id uuid not null,
  exam_id uuid not null,
  candidate_id uuid not null,
  question_id text not null constraint {table}_question_id_check check (question_id ~ '^q[0-9]{{1,6}}$'),
  {columns},
  constraint {table}_pkey primary key (examiner_id, exam_id, {key}),
  constraint {table}_exam_fkey foreign key (examiner_id, exam_id, candidate_id) references scribe.exams (examiner_id, id, candidate_id)
)
"""


# worked: whether the compiler worked on the entry. It is not part of the chain: an entry that failed there is kept like any other.
WORDS = _answer("exam_words", """seq integer not null,
  ts bigint not null,
  layer text not null constraint exam_words_layer_check check (layer in ('L1', 'L2', 'L3', 'L4')),
  source text not null constraint exam_words_source_check check (char_length(source) between 1 and 200),
  kind text not null constraint exam_words_kind_check check (kind in ('dictation', 'command', 'answer')),
  text text not null constraint exam_words_text_check check (char_length(text) between 1 and 20000),
  worked boolean not null,
  prev_hash text not null,
  hash text not null""")
# T3 and T4 (and T2) are in no exam, at no depth of a change, whatever the process that writes says; nor an AI, nor a verdict.
OPS = _answer("exam_ops", """seq integer not null,
  op jsonb not null,
  prev_hash text not null,
  hash text not null constraint exam_ops_hash_check check (hash ~ '^[0-9a-f]{64}$'),
  constraint exam_ops_chain_check check (coalesce(op ->> 'hash' = hash and op ->> 'prevHash' = prev_hash and (op ->> 'seq')::integer = seq, false)),
  constraint exam_ops_class_check check (coalesce(op ->> 'transform' in ('T0', 'T1') and op -> 'inverse' ->> 'transform' in ('T0', 'T1')
    and (op -> 'node' is null or op -> 'node' -> 'source' ->> 'transform' in ('T0', 'T1'))
    and not jsonb_path_exists(op, '$.**.transform ? (@ == "T2" || @ == "T3" || @ == "T4")', silent => true), false)),
  constraint exam_ops_actor_check check (coalesce(op ->> 'actor' in ('student', 'system') and op -> 'inverse' ->> 'actor' in ('student', 'system')
    and not jsonb_path_exists(op, '$.**.aiTouched ? (@ == true)', silent => true), false)),
  constraint exam_ops_verdict_check check (not jsonb_path_exists(op, '$.**.validation.status ? (@ != "unchecked")', silent => true)
    and not jsonb_path_exists(op, 'strict $.**.validation.checks[*]', silent => true))""")
# What the compiler shows of the answer now, for a page that comes back. No verdict can be in it.
ANSWERS = _answer("exam_answers", """words integer not null,
  ops integer not null,
  engine text not null constraint exam_answers_engine_check check (char_length(engine) <= 100),
  withheld jsonb not null constraint exam_answers_withheld_check check (jsonb_typeof(withheld) = 'array'),
  shown jsonb not null constraint exam_answers_shown_check check (jsonb_typeof(shown) = 'object' and octet_length(shown::text) <= 2097152
    and not jsonb_path_exists(shown, '$.**.verdict', silent => true) and not jsonb_path_exists(shown, '$.**.validation', silent => true))""", "question_id")

TOKENS = """
create table scribe.exam_tokens (
  examiner_id uuid not null,
  exam_id uuid not null,
  jti text not null constraint exam_tokens_jti_check check (jti ~ '^[0-9a-f]{32}$'),
  role text not null constraint exam_tokens_role_check check (role = 'candidate'),
  exp bigint not null,
  issued bigint not null,
  constraint exam_tokens_pkey primary key (examiner_id, exam_id, jti),
  constraint exam_tokens_exam_fkey foreign key (examiner_id, exam_id) references scribe.exams (examiner_id, id)
)
"""
REVOCATIONS = """
create table scribe.exam_revocations (
  examiner_id uuid not null,
  exam_id uuid not null,
  jti text not null,
  reason text not null constraint exam_revocations_reason_check check (reason in ('replaced', 'closed')),
  ts bigint not null,
  constraint exam_revocations_pkey primary key (examiner_id, exam_id, jti),
  constraint exam_revocations_token_fkey foreign key (examiner_id, exam_id, jti) references scribe.exam_tokens (examiner_id, exam_id, jti)
)
"""
REQUESTS = """
create table scribe.exam_requests (
  examiner_id uuid not null,
  exam_id uuid not null,
  user_id uuid not null,
  scope text not null constraint exam_requests_scope_check check (char_length(scope) <= 100),
  key text not null constraint exam_requests_key_check check (char_length(key) <= 200),
  request_hash text not null,
  response jsonb not null,
  constraint exam_requests_pkey primary key (examiner_id, exam_id, user_id, scope, key),
  constraint exam_requests_exam_fkey foreign key (examiner_id, exam_id) references scribe.exams (examiner_id, id)
)
"""

CURRENT_INVITE = """
create function scribe.current_invite() returns text language sql stable parallel safe
return nullif(current_setting('scribe.invite', true), '')
"""
# The exam that the current user sits now, or null. 24 hours after its start there is none any more.
CURRENT_EXAM = f"""
create function scribe.current_exam() returns uuid language sql stable parallel safe
return (select l.exam_id from scribe.exam_locks l where l.user_id = {ME} and l.until > now())
"""


def _key(user: str, shared: bool = False) -> str:
    """One account's practice and the start of its sitting are kept apart by this lock, which needs no right on any table."""
    return f"pg_advisory_xact_lock{'_shared' if shared else ''}(hashtextextended('scribe.exam ' || {user}::text, 0))"


# False without a user: nothing is to be seen then anyway.
GATE = f"""
create function scribe.practice_gate() returns boolean language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if {ME} is null then
    return false;
  end if;
  perform {_key(ME, shared=True)};
  return scribe.current_exam() is not null;
end $$
"""
SHUT = """
create function scribe.shut_in_exam() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if current_user in ('scribe_app', 'scribe_compiler', 'scribe_eraser') then
    if scribe.practice_gate() then
      raise exception 'this account sits an exam' using errcode = 'SCX01';
    end if;
  end if;
  return null;
end $$
"""
# An account that sits an exam is not closed, and neither is one whose exam is being sat.
SHUT_CLOSING = f"""
create function scribe.shut_closing() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if current_user = 'scribe_eraser' then
    if scribe.practice_gate() or exists (select 1 from scribe.exam_locks l where l.examiner_id = {ME} and l.until > now()) then
      raise exception 'a sitting is open' using errcode = 'SCX01';
    end if;
  end if;
  return null;
end $$
"""

NO = "using errcode = 'insufficient_privilege'"
OPEN = "('live', 'paused', 'time_up')"
GUARD = f"""
create function scribe.exam_guard() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
declare
  me uuid := {ME};
  step text;
begin
  if tg_op = 'INSERT' then
    if new.state <> 'draft' or new.candidate_id is not null or new.examiner_id is distinct from me or new.data -> 'meta' ->> 'mode' is distinct from new.mode then
      raise exception 'an exam starts as a draft' {NO};
    end if;
    perform {_key('new.examiner_id')};
    if (select count(*) from scribe.exams e where e.examiner_id = new.examiner_id) >= 500 then
      raise exception 'too many exams' using errcode = 'SCL11';
    end if;
    new.ready_at := null;
    new.started_at := null;
    return new;
  end if;
  step := old.state || '>' || new.state;
  if old.state in ('signed_off', 'closed') then
    raise exception 'immutable: the exam is over' {NO};
  end if;
  if new.mode <> old.mode or new.data -> 'meta' ->> 'mode' is distinct from old.mode or new.candidate_name <> old.candidate_name or new.request_hash <> old.request_hash then
    raise exception 'immutable: the mode of an exam' {NO};
  end if;
  new.started_at := old.started_at;
  if new.candidate_id is distinct from old.candidate_id then
    if old.candidate_id is not null or new.candidate_id is distinct from me or step not in ('draft>draft', 'questions_approved>questions_approved') or new.data <> old.data
       or new.ready_at is distinct from old.ready_at
       or not exists (select 1 from scribe.exam_invites i where i.examiner_id = old.examiner_id and i.exam_id = old.id and i.code_hash = scribe.current_invite()
                      and i.used_at is null and i.expires_at > clock_timestamp()) then
      raise exception 'a candidate comes by a code that is still good' {NO};
    end if;
    return new;
  end if;
  if me is null or me not in (old.examiner_id, coalesce(old.candidate_id, old.examiner_id)) then
    raise exception 'neither the examiner nor the candidate' {NO};
  end if;
  if new.ready_at is distinct from old.ready_at then
    if me is distinct from old.candidate_id or old.state not in ('draft', 'questions_approved') or new.state <> old.state then
      raise exception 'only the candidate says that they are ready' {NO};
    end if;
    new.ready_at := clock_timestamp();
  end if;
  if old.state in {OPEN} and old.started_at + interval '24 hours' <= now() and new.state <> 'closed' then
    raise exception 'the sitting is over' {NO};
  end if;
  if old.state not in ('draft', 'questions_approved') and (new.data -> 'questions' is distinct from old.data -> 'questions' or new.data -> 'meta' is distinct from old.data -> 'meta'
     or new.data -> 'approved' is distinct from old.data -> 'approved') then
    raise exception 'immutable: the paper is fixed once the exam has started' {NO};
  end if;
  if me <> old.examiner_id and (new.data -> 'extra' is distinct from old.data -> 'extra' or new.data -> 'meta' is distinct from old.data -> 'meta'
     or new.data -> 'questions' is distinct from old.data -> 'questions' or new.data -> 'approved' is distinct from old.data -> 'approved') then
    raise exception 'the paper and the time are the examiner''s' {NO};
  end if;
  if step not in ('draft>draft', 'questions_approved>questions_approved', 'live>live', 'paused>paused', 'time_up>time_up', 'submitted>submitted', 'draft>questions_approved',
                  'questions_approved>draft', 'questions_approved>live', 'live>paused', 'paused>live', 'live>time_up', 'time_up>live', 'live>submitted', 'time_up>submitted',
                  'submitted>signed_off', 'draft>closed', 'questions_approved>closed', 'live>closed', 'paused>closed', 'time_up>closed') then
    raise exception 'state: not a legal step' {NO};
  end if;
  if step in ('live>submitted', 'time_up>submitted') and me is distinct from old.candidate_id then
    raise exception 'only the candidate submits' {NO};
  end if;
  if me <> old.examiner_id and step in ('draft>questions_approved', 'questions_approved>draft', 'questions_approved>live', 'live>paused', 'paused>live', 'time_up>live',
     'submitted>signed_off', 'draft>closed', 'questions_approved>closed') then
    raise exception 'this step is the examiner''s' {NO};
  end if;
  if new.state = 'closed' and me <> old.examiner_id and old.started_at + interval '24 hours' > now() then
    raise exception 'only the examiner closes a sitting before its time' {NO};
  end if;
  if step = 'questions_approved>live' then
    if not exists (select 1 from scribe.examiners x where x.user_id = me and x.revoked_at is null) then
      raise exception 'not an examiner any more' {NO};
    end if;
    if old.candidate_id is null or coalesce(old.ready_at, '-infinity') < clock_timestamp() - interval '60 minutes' then
      raise exception 'the candidate is not ready' using errcode = 'SCX03';
    end if;
    new.started_at := now();
  end if;
  return new;
end $$
"""
# The locks of both accounts first, in one order: what either of them was doing then has ended, and is seen, or has not begun, and sees this.
HOLD = f"""
create function scribe.exam_hold() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if new.candidate_id is distinct from old.candidate_id then
    update scribe.exam_invites i set used_at = now(), used_by = new.candidate_id where i.examiner_id = new.examiner_id and i.exam_id = new.id;
  end if;
  if old.state = 'questions_approved' and new.state = 'live' then
    perform {_key('least(new.examiner_id, new.candidate_id)')};
    perform {_key('greatest(new.examiner_id, new.candidate_id)')};
    if not exists (select 1 from scribe.users u where u.id = {ME}) then
      raise exception 'the account is closed' {NO};
    end if;
    perform set_config('scribe.lapsed', new.candidate_id::text, true);  -- a lock that ran out, whoever's exam it was of
    delete from scribe.exam_locks l where l.user_id = new.candidate_id and l.until <= now();
    perform set_config('scribe.lapsed', '', true);
    begin
      insert into scribe.exam_locks (user_id, examiner_id, exam_id, until) values (new.candidate_id, new.examiner_id, new.id, new.started_at + interval '24 hours');
    exception when unique_violation then
      raise exception 'the candidate sits another exam' using errcode = 'SCX02';
    end;
  elsif old.state in {OPEN} and new.state not in {OPEN} then
    delete from scribe.exam_locks l where l.examiner_id = new.examiner_id and l.exam_id = new.id;
  end if;
  return null;
end $$
"""
LOCK_GUARD = f"""
create function scribe.exam_lock_guard() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'a lock never changes' {NO};
  end if;
  if tg_op = 'DELETE' then
    if old.until > now() and exists (select 1 from scribe.exams e where e.examiner_id = old.examiner_id and e.id = old.exam_id and e.state in {OPEN}) then
      raise exception 'the sitting is open' {NO};
    end if;
    return old;
  end if;
  select e.started_at + interval '24 hours' into new.until from scribe.exams e
    where e.examiner_id = new.examiner_id and e.id = new.exam_id and e.candidate_id = new.user_id and e.state in {OPEN};
  if not found then
    raise exception 'there is no such sitting' {NO};
  end if;
  return new;
end $$
"""
INVITE_GUARD = f"""
create function scribe.exam_invite_guard() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    new.used_at := null;
    new.used_by := null;
  elsif old.used_at is not null or new.examiner_id <> old.examiner_id or new.exam_id <> old.exam_id then
    raise exception 'a code is used once' {NO};
  elsif new.used_at is not null or new.used_by is not null then
    if new.code_hash <> old.code_hash or new.expires_at <> old.expires_at or not exists (select 1 from scribe.exams e
       where e.examiner_id = new.examiner_id and e.id = new.exam_id and e.candidate_id = new.used_by) then
      raise exception 'a code is used by who was bound by it' {NO};
    end if;
    return new;
  end if;
  if new.expires_at > clock_timestamp() + interval '15 days' or not exists (select 1 from scribe.exams e
     where e.examiner_id = new.examiner_id and e.id = new.exam_id and e.candidate_id is null and e.state in ('draft', 'questions_approved') and e.examiner_id = {ME})
     or not exists (select 1 from scribe.examiners x where x.user_id = {ME} and x.revoked_at is null) then
    raise exception 'there is nobody to invite' {NO};
  end if;
  return new;
end $$
"""
APPEND_ONLY = f"""
create function scribe.append_only() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  raise exception 'append_only: %', tg_table_name {NO};
end $$
"""
# Only the next row of a chain, while the sitting is open, by its candidate. A word's hash is computed again here, as ledger.ts does.
NEXT = f"""
create function scribe.exam_next() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
declare
  s text;
  n integer;
  last text;
begin
  select e.state into s from scribe.exams e where e.examiner_id = new.examiner_id and e.id = new.exam_id for no key update;
  if tg_table_name = 'exam_log' then
    if s is null or s in ('signed_off', 'closed') then
      raise exception 'append_only: the exam is over' {NO};
    end if;
    if new.entry ->> 'actor' <> 'system' and new.entry ->> 'kind' <> 'submit_cancelled' and not exists (select 1 from scribe.exams e where e.examiner_id = new.examiner_id and e.id = new.exam_id
       and {ME} = case new.entry ->> 'actor' when 'examiner' then e.examiner_id else e.candidate_id end) then
      raise exception 'an entry is by who it says' {NO};
    end if;
    select l.seq, l.hash into n, last from scribe.exam_log l where l.examiner_id = new.examiner_id and l.exam_id = new.exam_id order by l.seq desc limit 1;
  else
    if s is distinct from 'live' or new.candidate_id is distinct from {ME} or scribe.current_exam() is distinct from new.exam_id then
      raise exception 'session_closed' {NO};
    end if;
    if tg_table_name = 'exam_words' then
      select w.seq, w.hash into n, last from scribe.exam_words w
        where w.examiner_id = new.examiner_id and w.exam_id = new.exam_id and w.question_id = new.question_id order by w.seq desc limit 1;
      if new.hash is distinct from encode(sha256(convert_to(new.prev_hash || '{{"seq":' || new.seq || ',"ts":' || new.ts || ',"layer":' || to_json(new.layer) || ',"source":' || to_json(new.source)
         || ',"kind":' || to_json(new.kind) || ',"text":' || to_json(new.text) || '}}', 'UTF8')), 'hex') then
        raise exception 'append_only: the hash is not the hash of these words' {NO};
      end if;
    else
      select o.seq, o.hash into n, last from scribe.exam_ops o
        where o.examiner_id = new.examiner_id and o.exam_id = new.exam_id and o.question_id = new.question_id order by o.seq desc limit 1;
    end if;
  end if;
  if new.seq <> coalesce(n, 0) + 1 or new.prev_hash is distinct from coalesce(last, repeat('0', 64)) then
    raise exception 'append_only: not the next row of %', tg_table_name {NO};
  end if;
  return new;
end $$
"""
ANSWER_GUARD = f"""
create function scribe.exam_answer_guard() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if new.candidate_id is distinct from {ME} or scribe.current_exam() is distinct from new.exam_id
     or not exists (select 1 from scribe.exams e where e.examiner_id = new.examiner_id and e.id = new.exam_id and e.state = 'live') then
    raise exception 'session_closed' {NO};
  end if;
  return new;
end $$
"""

PRACTICE = {"documents": "ce", "document_words": "c", "objects": "c", "versions": "c", "compilations": "c", "readings": "c", "idempotency_keys": "ce", "defence_sessions": "c",
            "defence_answers": "c", "consents": "e", "graph_nodes": "e", "graph_edges": "", "graph_evidence": ""}  # and who uses it besides the app
TABLES = ("exam_requests", "exam_revocations", "exam_tokens", "exam_answers", "exam_ops", "exam_words", "exam_log", "exam_locks", "exam_invites", "exams", "examiners")
TRIGGERS = ("shut_in_exam", "shut_closing", "exam_guard", "exam_hold", "exam_lock_guard", "exam_invite_guard", "append_only", "exam_next", "exam_answer_guard")
NOW_EXAM = "(select scribe.current_exam())"


def _party(table: str, who: str = f"{ME} in (e.examiner_id, e.candidate_id)") -> str:
    return f"exists (select 1 from scribe.exams e where e.examiner_id = {table}.examiner_id and e.id = {table}.exam_id and {who})"


def _answers(table: str, **kw: str) -> list[str]:
    """The candidate's own; and the examiner's when the candidate has handed it in, or the sitting was closed."""
    over = f"e.examiner_id = {ME} and e.state in ('submitted', 'signed_off', 'closed')"
    return exam_table(table, f"candidate_id = {ME} or (examiner_id = {ME} and {_party(table, over)})", own=f"candidate_id = {ME}",
                      elsewhere=f"{NOW_EXAM} is null or (exam_id = {NOW_EXAM} and candidate_id = {ME})", **kw)


def upgrade() -> None:
    key = "examiner_id, exam_id"
    answer = f"{key}, candidate_id, question_id"
    for sql in (
        CHECK_ROLE,
        EXAMINERS, EXAMS, INVITES, LOCKS, LOG, WORDS, OPS, ANSWERS, TOKENS, REVOCATIONS, REQUESTS,
        "create index exams_candidate on scribe.exams (candidate_id)",
        "create index exam_locks_examiner on scribe.exam_locks (examiner_id)",
        CURRENT_INVITE, CURRENT_EXAM, GATE, SHUT, SHUT_CLOSING, GUARD, HOLD, LOCK_GUARD, INVITE_GUARD, APPEND_ONLY, NEXT, ANSWER_GUARD,
        "revoke all on function scribe.current_invite(), scribe.current_exam(), scribe.practice_gate(), " + ", ".join(f"scribe.{f}()" for f in TRIGGERS) + " from public",
        # triggers of one kind run in the order of their names
        "create trigger guard before insert or update on scribe.exams for each row execute function scribe.exam_guard()",
        "create trigger hold after update on scribe.exams for each row execute function scribe.exam_hold()",
        "create trigger touch_row before insert or update on scribe.exams for each row execute function scribe.touch_row('id', 'examiner_id', 'create_key')",
        "create trigger touch_row before insert or update on scribe.examiners for each row execute function scribe.touch_row('user_id')",
        "create trigger guard before insert or update or delete on scribe.exam_locks for each row execute function scribe.exam_lock_guard()",
        "create trigger guard before insert or update on scribe.exam_invites for each row execute function scribe.exam_invite_guard()",
        "create trigger guard before insert or update on scribe.exam_answers for each row execute function scribe.exam_answer_guard()",
        *(f"create trigger next before insert on scribe.{t} for each row execute function scribe.exam_next()" for t in ("exam_log", "exam_words", "exam_ops")),
        *(f"create trigger append_only before update or delete on scribe.{t} for each row execute function scribe.append_only()"
          for t in ("exam_log", "exam_words", "exam_ops", "exam_tokens", "exam_revocations", "exam_requests")),
        *(f"create trigger no_delete before delete on scribe.{t} for each row execute function scribe.append_only()" for t in ("exams", "exam_invites", "exam_answers")),
        # the exam role
        "grant usage on schema scribe to scribe_exam",
        "grant select on scribe.alembic_version to scribe_exam",
        "grant execute on function scribe.current_user_id(), scribe.current_invite(), scribe.current_exam() to scribe_exam",
        f"create policy exam_select on scribe.users for select to scribe_exam using (id = {ME} and deleted_at is null)",
        "grant select (id, deleted_at) on scribe.users to scribe_exam",
        *exam_table("examiners", f"user_id = {ME}"),
        *exam_table("exam_invites", f"examiner_id = {ME} or ({ME} is not null and code_hash = scribe.current_invite())", adds=f"examiner_id = {ME}",
                    insert=f"{key}, code_hash, expires_at", update="code_hash, expires_at, used_at, used_by", elsewhere=f"{NOW_EXAM} is null"),
        *exam_table("exams", f"{ME} in (examiner_id, candidate_id) or ({ME} is not null and candidate_id is null and exists (select 1 from scribe.exam_invites i "
                    "where i.examiner_id = exams.examiner_id and i.exam_id = exams.id and i.code_hash = scribe.current_invite()))",
                    adds=f"examiner_id = {ME} and exists (select 1 from scribe.examiners x where x.user_id = {ME} and x.revoked_at is null)",
                    insert="examiner_id, mode, candidate_name, data, create_key, request_hash", update="state, data, candidate_id, ready_at",
                    elsewhere=f"{NOW_EXAM} is null or (id = {NOW_EXAM} and candidate_id = {ME})"),
        *exam_table("exam_locks", f"{ME} in (user_id, examiner_id) or ({ME} is not null and until <= now() and user_id::text = current_setting('scribe.lapsed', true))", insert=f"user_id, {key}, until",
                    delete=f"{ME} in (user_id, examiner_id) or ({ME} is not null and until <= now() and user_id::text = current_setting('scribe.lapsed', true))"),
        *exam_table("exam_log", _party("exam_log"), insert=f"{key}, seq, entry, prev_hash, hash"),
        *_answers("exam_words", insert=f"{answer}, seq, ts, layer, source, kind, text, worked, prev_hash, hash"),
        *_answers("exam_ops", insert=f"{answer}, seq, op, prev_hash, hash"),
        *_answers("exam_answers", insert=f"{answer}, words, ops, engine, withheld, shown", update="words, ops, engine, withheld, shown"),
        *exam_table("exam_tokens", _party("exam_tokens"), adds=_party("exam_tokens", f"e.candidate_id = {ME}"), insert=f"{key}, jti, role, exp, issued"),
        *exam_table("exam_revocations", _party("exam_revocations"), insert=f"{key}, jti, reason, ts"),
        *exam_table("exam_requests", f"user_id = {ME} and {_party('exam_requests')}", insert=f"{key}, user_id, scope, key, request_hash, response"),
        # what an account that sits an exam cannot do, for the other roles
        "grant execute on function scribe.current_exam(), scribe.practice_gate() to scribe_app, scribe_compiler, scribe_eraser",
        "drop policy active_account on scribe.exam_locks",
        *(x for role, lock, seen in (("scribe_app", "active_account", f"user_id = {ME}"), ("scribe_compiler", "compiler_active", f"user_id = {ME}"),
                                     ("scribe_eraser", "eraser_closed", f"{ME} in (user_id, examiner_id)")) for x in (
            f"create policy {lock} on scribe.exam_locks as restrictive for all to {role} using ({seen}) with check ({seen})",
            f"create policy {role.removeprefix('scribe_')}_select on scribe.exam_locks for select to {role} using ({seen})",
            f"grant select (user_id, examiner_id, exam_id, until) on scribe.exam_locks to {role}")),
        *(x for t, who in PRACTICE.items() for x in shut_in_exam(t, *({"c": "scribe_compiler", "e": "scribe_eraser"}[w] for w in who))),
        "create trigger a_not_in_exam before update on scribe.users for each statement execute function scribe.shut_closing()",
        f"create policy not_in_exam on scribe.users as restrictive for update to scribe_eraser using (id = {ME} and {NOW_EXAM} is null and not exists (select 1 from scribe.exam_locks l "
        f"where l.examiner_id = {ME} and l.until > now())) with check (id = {ME})",
        # the administrator's command: one account at a time
        f"create policy owner_all on scribe.examiners for all to scribe_owner using (user_id = {ME}) with check (user_id = {ME})",
    ):
        op.execute(sql)


def downgrade() -> None:
    for sql in (
        "drop policy not_in_exam on scribe.users",
        "drop trigger a_not_in_exam on scribe.users",
        *(x for t in PRACTICE for x in (f"drop trigger a_not_in_exam on scribe.{t}", f"drop policy not_in_exam on scribe.{t}")),
        # policies, functions and tables name each other
        *(f"drop policy exam_{p} on scribe.{t}" for t in ("exams", "exam_invites") for p in ("active", "select", "insert", "update")),
        *(f"drop table scribe.{t}" for t in TABLES[:7]),
        "drop function scribe.current_exam()",
        *(f"drop table scribe.{t}" for t in TABLES[7:]),
        "drop function scribe.current_invite()",
        "drop function scribe.practice_gate()",
        *(f"drop function scribe.{f}()" for f in TRIGGERS),
        "drop policy exam_select on scribe.users",
        *(f"revoke all on scribe.{t} from scribe_exam" for t in ("users", "alembic_version")),
        "revoke all on function scribe.current_user_id() from scribe_exam",
        "revoke all on schema scribe from scribe_exam",
    ):
        op.execute(sql)
