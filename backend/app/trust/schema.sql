-- SQLite schema of the prototype (the Postgres one is supabase/migrations/001_init.sql).
--
-- The append-only tables are WITHOUT ROWID and have no unique key but their primary key, and every one has
-- a BEFORE INSERT trigger that only accepts the next row: that is what stops INSERT OR REPLACE and upserts,
-- which would otherwise delete a row without firing a DELETE trigger.
--
-- What triggers cannot stop: someone who can write the database FILE can drop the triggers. The hash chains
-- then show the change, unless the whole chain is rebuilt; the signed heads in an exported bundle show that.

create table if not exists sessions (
  id text primary key not null,
  mode text not null check (mode in ('scribe','assessment')),
  state text not null check (state in ('draft','questions_approved','live','paused','time_up','submitted','signed_off')),
  created_ts integer not null,
  data text not null check (json_valid(data))
) without rowid;

create table if not exists documents (
  id text primary key not null,
  mode text not null check (mode in ('practice','scribe','assessment')),
  session_id text references sessions(id),
  question_id text,
  key_hash text,
  created_ts integer not null,
  check ((mode = 'practice') = (session_id is null)),
  check ((mode = 'practice') = (key_hash is not null)),
  check ((session_id is null) = (question_id is null))
) without rowid;

create table if not exists ledger (
  document_id text not null references documents(id),
  seq integer not null check (typeof(seq) = 'integer'),
  ts integer not null check (typeof(ts) = 'integer'),
  layer text not null check (layer in ('L1','L2','L3','L4')),
  source text not null check (json_valid(source)),
  kind text not null check (kind in ('dictation','command','answer')),
  text text not null check (json_valid(text)),
  prev_hash text not null check (length(prev_hash) = 64),
  hash text not null check (length(hash) = 64 and hash not glob '*[^0-9a-f]*'),
  primary key (document_id, seq)
) without rowid;

create table if not exists ops (
  document_id text not null references documents(id),
  seq integer not null check (typeof(seq) = 'integer'),
  grp integer not null check (typeof(grp) = 'integer'),
  kind text not null check (kind in ('insert','delete','replace_subtree','set_attr','move')),
  target text not null check (json_valid(target)),
  transform text not null check (transform in ('T0','T1','T2','T3','T4')),
  actor text not null check (actor in ('student','system','ai_proposal','examiner')),
  label text check (label is null or json_valid(label)),
  path text check (path is null or json_valid(path)),
  attr text check (attr is null or json_valid(attr)),
  node text check (node is null or json_valid(node)),
  after text check (after is null or json_valid(after)),
  before text check (before is null or json_valid(before)),
  inverse text not null check (json_valid(inverse)),
  ts integer not null check (typeof(ts) = 'integer'),
  prev_hash text not null check (length(prev_hash) = 64),
  hash text not null check (length(hash) = 64 and hash not glob '*[^0-9a-f]*'),
  primary key (document_id, seq)
) without rowid;

create table if not exists session_log (
  session_id text not null references sessions(id),
  seq integer not null check (typeof(seq) = 'integer'),
  entry text not null check (json_valid(entry)),
  prev_hash text not null check (length(prev_hash) = 64),
  hash text not null check (length(hash) = 64 and hash not glob '*[^0-9a-f]*'),
  primary key (session_id, seq)
) without rowid;

create table if not exists tokens (
  jti text primary key not null,
  session_id text not null references sessions(id),
  role text not null check (role in ('candidate','examiner')),
  exp integer not null,
  issued_ts integer not null
) without rowid;

create table if not exists revocations (
  jti text primary key not null references tokens(jti),
  reason text not null check (reason in ('replaced','closed')),
  ts integer not null
) without rowid;

create table if not exists idempotency (
  scope text not null,
  key text not null,
  request_hash text not null,
  response text not null,
  primary key (scope, key)
) without rowid;

-- ---------------------------------------------------------------- append-only: update and delete
create trigger if not exists ledger_no_update before update on ledger begin select raise(abort, 'append_only: ledger'); end;
create trigger if not exists ledger_no_delete before delete on ledger begin select raise(abort, 'append_only: ledger'); end;
create trigger if not exists ops_no_update before update on ops begin select raise(abort, 'append_only: ops'); end;
create trigger if not exists ops_no_delete before delete on ops begin select raise(abort, 'append_only: ops'); end;
create trigger if not exists session_log_no_update before update on session_log begin select raise(abort, 'append_only: session_log'); end;
create trigger if not exists session_log_no_delete before delete on session_log begin select raise(abort, 'append_only: session_log'); end;
create trigger if not exists tokens_no_update before update on tokens begin select raise(abort, 'append_only: tokens'); end;
create trigger if not exists tokens_no_delete before delete on tokens begin select raise(abort, 'append_only: tokens'); end;
create trigger if not exists revocations_no_update before update on revocations begin select raise(abort, 'append_only: revocations'); end;
create trigger if not exists revocations_no_delete before delete on revocations begin select raise(abort, 'append_only: revocations'); end;
create trigger if not exists idempotency_no_update before update on idempotency begin select raise(abort, 'append_only: idempotency'); end;
create trigger if not exists idempotency_no_delete before delete on idempotency begin select raise(abort, 'append_only: idempotency'); end;

-- ---------------------------------------------------------------- append-only: only the next row
create trigger if not exists ledger_next before insert on ledger begin
  select raise(abort, 'append_only: no such document') where not exists (select 1 from documents where id = new.document_id);
  select raise(abort, 'append_only: ledger is out of sequence')
    where new.seq is not (select coalesce(max(seq), 0) + 1 from ledger where document_id = new.document_id);
  select raise(abort, 'append_only: ledger chain')
    where new.prev_hash is not coalesce((select hash from ledger where document_id = new.document_id order by seq desc limit 1), '0000000000000000000000000000000000000000000000000000000000000000');
  select raise(abort, 'session_closed: ledger')
    where (select mode from documents where id = new.document_id) <> 'practice'
      and coalesce((select s.state from sessions s join documents d on d.session_id = s.id where d.id = new.document_id), '') <> 'live';
end;

create trigger if not exists ops_next before insert on ops begin
  select raise(abort, 'append_only: no such document') where not exists (select 1 from documents where id = new.document_id);
  select raise(abort, 'append_only: ops are out of sequence')
    where new.seq is not (select coalesce(max(seq), 0) + 1 from ops where document_id = new.document_id);
  select raise(abort, 'append_only: ops chain')
    where new.prev_hash is not coalesce((select hash from ops where document_id = new.document_id order by seq desc limit 1), '0000000000000000000000000000000000000000000000000000000000000000');
  select raise(abort, 'session_closed: ops')
    where (select mode from documents where id = new.document_id) <> 'practice'
      and coalesce((select s.state from sessions s join documents d on d.session_id = s.id where d.id = new.document_id), '') <> 'live';
end;

-- The exam guard: the last line of defence after the op validator. It looks at the document's own mode, at
-- the op's class, and at the classes inside the node and the inverse.
create trigger if not exists ops_exam_guard before insert on ops
when coalesce((select mode from documents where id = new.document_id), 'scribe') <> 'practice'
begin
  select raise(abort, 'exam_guard: T3 and T4 are never allowed in an exam') where new.transform in ('T3', 'T4');
  select raise(abort, 'exam_guard: only T0 and T1 are allowed in an exam') where new.transform not in ('T0', 'T1');
  select raise(abort, 'exam_guard: AI proposals are not allowed in an exam') where new.actor = 'ai_proposal';
  select raise(abort, 'exam_guard: inverse class') where coalesce(json_extract(new.inverse, '$.transform'), '') not in ('T0', 'T1');
  select raise(abort, 'exam_guard: node source class')
    where new.node is not null and coalesce(json_extract(new.node, '$.source.transform'), '') not in ('T0', 'T1');
end;

create trigger if not exists session_log_next before insert on session_log begin
  select raise(abort, 'append_only: session log is out of sequence')
    where new.seq is not (select coalesce(max(seq), 0) + 1 from session_log where session_id = new.session_id);
  select raise(abort, 'append_only: session log chain')
    where new.prev_hash is not coalesce((select hash from session_log where session_id = new.session_id order by seq desc limit 1), '0000000000000000000000000000000000000000000000000000000000000000');
  select raise(abort, 'append_only: the session is signed off or missing')
    where coalesce((select state from sessions where id = new.session_id), 'signed_off') = 'signed_off';
end;

create trigger if not exists tokens_once before insert on tokens begin
  select raise(abort, 'append_only: tokens') where exists (select 1 from tokens where jti = new.jti);
end;
create trigger if not exists revocations_once before insert on revocations begin
  select raise(abort, 'append_only: revocations') where exists (select 1 from revocations where jti = new.jti);
end;
create trigger if not exists idempotency_once before insert on idempotency begin
  select raise(abort, 'append_only: idempotency') where exists (select 1 from idempotency where scope = new.scope and key = new.key);
end;

-- ---------------------------------------------------------------- documents and sessions: the mode never changes
create trigger if not exists documents_no_update before update on documents begin select raise(abort, 'immutable: documents'); end;
create trigger if not exists documents_no_delete before delete on documents begin select raise(abort, 'immutable: documents'); end;
create trigger if not exists documents_once before insert on documents begin
  select raise(abort, 'immutable: documents') where exists (select 1 from documents where id = new.id);
  select raise(abort, 'immutable: document mode is the session mode')
    where new.session_id is not null and new.mode is not (select mode from sessions where id = new.session_id);
end;

create trigger if not exists sessions_no_delete before delete on sessions begin select raise(abort, 'immutable: sessions'); end;
create trigger if not exists sessions_once before insert on sessions begin
  select raise(abort, 'immutable: sessions') where exists (select 1 from sessions where id = new.id);
  select raise(abort, 'immutable: a session starts as a draft') where new.state <> 'draft';
end;
create trigger if not exists sessions_update before update on sessions begin
  select raise(abort, 'immutable: session mode') where new.id is not old.id or new.mode is not old.mode or new.created_ts is not old.created_ts;
  select raise(abort, 'immutable: session mode') where json_extract(new.data, '$.meta.mode') is not old.mode;
  select raise(abort, 'immutable: the session is signed off') where old.state = 'signed_off';
  select raise(abort, 'immutable: the paper is fixed once the exam has started')
    where old.state not in ('draft', 'questions_approved')
      and (json_extract(new.data, '$.questions') is not json_extract(old.data, '$.questions')
        or json_extract(new.data, '$.meta') is not json_extract(old.data, '$.meta')
        or json_extract(new.data, '$.approved') is not json_extract(old.data, '$.approved'));
  select raise(abort, 'state: not a legal step') where not (
       (old.state = 'draft' and new.state in ('draft', 'questions_approved'))
    or (old.state = 'questions_approved' and new.state in ('draft', 'questions_approved', 'live'))
    or (old.state = 'live' and new.state in ('live', 'paused', 'time_up', 'submitted'))
    or (old.state = 'paused' and new.state in ('paused', 'live'))
    or (old.state = 'time_up' and new.state in ('time_up', 'live', 'submitted'))
    or (old.state = 'submitted' and new.state in ('submitted', 'signed_off')));
end;
