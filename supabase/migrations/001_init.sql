-- SCRIBE 3.0 initial schema for Supabase Postgres (blueprint section 13).
--
-- The prototype runs on SQLite (backend/app/trust/schema.sql). This file has NOT been applied to any
-- Supabase project. supabase/tests/run.mjs runs it on an in-process Postgres 17 (PGlite) with a small
-- stand-in for Supabase's `auth` schema and roles.
--
-- Where this differs from the listing in blueprint section 13, and why:
--  * exam_sessions.status uses the states the prototype implements;
--  * one sitting has one document per question, so documents point at their session, not the reverse;
--  * the bearer policy token is not stored: only its id (policy_jti), plus a revocation table;
--  * utterances and ops carry the exact hashed text, and triggers RECOMPUTE every hash, so a wrong chain is
--    refused even from a role that bypasses RLS;
--  * integrity_events is the hash-chained session log.
--
-- Hashes are those of the TypeScript core and the Python port (web/src/core/air, backend/app/trust). Postgres
-- text cannot hold U+0000 or lone surrogates; such input is refused here, so the gateway must keep it elsewhere.
--
-- What this cannot stop: a superuser or the table owner can disable triggers. The chains then show the change,
-- and the signed heads in an exported record show a rebuilt chain.

create schema if not exists app_private;
revoke all on schema app_private from public;

-- ======================================================================== identity, consent, institutions
create table public.institutions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text check (kind in ('school','university','ngo','academy','coaching')),
  board text,
  state text,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  role text not null check (role in ('student','educator','examiner','guardian','admin')),
  institution_id uuid references public.institutions,
  preferred_lang text not null default 'en',
  is_minor boolean not null,
  kg_opt_in boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.guardian_consents (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles,
  guardian_id uuid not null references public.profiles,
  method text,
  scope jsonb not null,
  granted_at timestamptz,
  revoked_at timestamptz
);

-- ======================================================================== exams and documents
create table public.exams (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions,
  title text not null,
  paper_path text,
  questions_approved_by uuid references public.profiles,
  release_at timestamptz,
  policy jsonb not null
);

create table public.exam_sessions (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exams,
  candidate_id uuid not null references public.profiles,
  mode text not null check (mode in ('scribe','assessment')),
  policy_jti text,
  compensatory_minutes int not null default 0 check (compensatory_minutes >= 0),
  status text not null default 'draft'
    check (status in ('draft','questions_approved','live','paused','time_up','submitted','signed_off','void')),
  examiner_id uuid references public.profiles,
  signed_off_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.revoked_policy_tokens (
  jti text primary key,
  session_id uuid not null references public.exam_sessions,
  reason text not null check (reason in ('replaced','closed')),
  at timestamptz not null default now()
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles,
  institution_id uuid references public.institutions,
  mode text not null check (mode in ('practice','scribe','assessment')),
  exam_session_id uuid references public.exam_sessions,
  question_id text,
  title text,
  subject text,
  lang_source text,
  lang_render text,
  created_at timestamptz not null default now(),
  check ((mode = 'practice') = (exam_session_id is null)),
  check ((exam_session_id is null) = (question_id is null))
);
create index on public.documents (owner_id);
create index on public.documents (exam_session_id);

-- ======================================================================== Layer A (append-only, hash-chained)
create table public.utterances (
  id bigserial primary key,
  document_id uuid not null references public.documents on delete cascade,
  seq int not null,
  ts_ms bigint not null,
  input_layer text not null check (input_layer in ('L1','L2','L3','L4')),
  input_source text not null,
  kind text not null check (kind in ('dictation','command','answer')),
  lang text,
  text text not null,
  audio_ref text,
  word_conf jsonb,
  client_seq bigint,
  received_at timestamptz not null default now(),
  prev_hash bytea not null,
  hash bytea not null,
  unique (document_id, seq),
  unique (document_id, client_seq)
);

-- ======================================================================== op log (append-only, hash-chained)
create table public.ops (
  id bigserial primary key,
  document_id uuid not null references public.documents on delete cascade,
  seq bigint not null,
  grp bigint not null,
  actor_kind text not null check (actor_kind in ('student','system','ai_proposal','examiner')),
  actor_id uuid,
  kind text not null check (kind in ('insert','delete','replace_subtree','set_attr','move')),
  target_node text not null,
  before jsonb,
  after jsonb,
  inverse jsonb not null,
  transform_class text not null check (transform_class in ('T0','T1','T2','T3','T4')),
  status text not null default 'applied' check (status in ('applied','proposed','rejected','undone')),
  source_utterances bigint[],
  parent_op bigint,
  idempotency_key text,
  body text not null, -- canonical JSON of the op without its hash: exactly what was hashed
  created_at timestamptz not null default now(),
  prev_hash bytea not null,
  hash bytea not null,
  unique (document_id, seq),
  unique (document_id, idempotency_key)
);

-- ======================================================================== Layer B: materialised AIR
create table public.nodes (
  id text not null,
  document_id uuid not null references public.documents on delete cascade,
  parent_id text,
  order_key text not null,
  type text not null,
  schema text not null,
  role text,
  spoken_names text[],
  payload jsonb not null,
  validation_status text not null default 'unchecked'
    check (validation_status in ('verified','consistent','unchecked','conflict','invalid')),
  parse_conf real,
  version int not null,
  deleted boolean not null default false,
  last_op bigint,
  primary key (document_id, id)
);
create index on public.nodes (document_id, parent_id, order_key);

create table public.node_sources (
  document_id uuid not null,
  node_id text not null,
  utterance_id bigint not null references public.utterances on delete cascade,
  span int4range not null,
  transform_class text not null check (transform_class in ('T0','T1','T2','T3','T4')),
  primary key (document_id, node_id, utterance_id, span),
  foreign key (document_id, node_id) references public.nodes on delete cascade
);

create table public.node_deps (
  document_id uuid not null,
  from_node text not null,
  to_node text not null,
  kind text not null default 'derived_from',
  primary key (document_id, from_node, to_node),
  foreign key (document_id, from_node) references public.nodes on delete cascade,
  foreign key (document_id, to_node) references public.nodes on delete cascade
);

-- ======================================================================== semantic layer and validation
create table public.claims (
  id text not null,
  document_id uuid not null references public.documents on delete cascade,
  kind text,
  args jsonb,
  conditions jsonb,
  concept_ids uuid[],
  primary key (document_id, id)
);

create table public.claim_links (
  document_id uuid not null,
  claim_id text not null,
  node_id text not null,
  relation text not null check (relation in ('expresses','depicts','derives')),
  primary key (document_id, claim_id, node_id),
  foreign key (document_id, claim_id) references public.claims on delete cascade,
  foreign key (document_id, node_id) references public.nodes on delete cascade
);

create table public.validations (
  id bigserial primary key,
  document_id uuid not null,
  node_id text not null,
  node_version int not null,
  checker text not null,
  checker_version text not null,
  inputs_hash bytea,
  verdict text not null check (verdict in ('verified','consistent','unchecked','conflict','invalid')),
  detail jsonb,
  ms int,
  created_at timestamptz not null default now(),
  foreign key (document_id, node_id) references public.nodes on delete cascade,
  -- a checker that ran out of time never passes
  check (not (verdict in ('verified','consistent') and coalesce(detail ->> 'code', '') = 'checker_timeout'))
);

create table public.clarifications (
  id bigserial primary key,
  document_id uuid not null references public.documents on delete cascade,
  node_id text,
  question text not null,
  options jsonb,
  answer text,
  blocking boolean not null default false,
  answered_at timestamptz
);

-- ======================================================================== oral defence (practice only)
create table public.defence_turns (
  id bigserial primary key,
  document_id uuid not null references public.documents on delete cascade,
  question text not null,
  target_claims text[],
  answer_utterance bigint references public.utterances on delete cascade,
  judgement jsonb,
  difficulty text,
  created_at timestamptz not null default now()
);

-- ======================================================================== knowledge graph (opt-in, practice only)
create table public.concepts (id uuid primary key default gen_random_uuid(), key text unique, subject text, labels jsonb, curriculum jsonb);
create table public.concept_edges (
  from_id uuid not null references public.concepts,
  to_id uuid not null references public.concepts,
  kind text not null check (kind in ('prerequisite','related','same_as')),
  primary key (from_id, to_id, kind)
);
create table public.evidence_events (
  id bigserial primary key,
  user_id uuid not null references public.profiles on delete cascade,
  concept_id uuid not null references public.concepts,
  kind text not null check (kind in ('encountered','explained','demonstrated','uncertain','needs_practice')),
  source_document uuid references public.documents on delete cascade,
  source_node text,
  weight real,
  created_at timestamptz not null default now()
);
create table public.glossary_terms (
  id bigserial primary key, subject text, board text, lang text, term text not null,
  concept_id uuid references public.concepts
);

-- ======================================================================== integrity and export
create table public.integrity_events ( -- the session log
  id bigserial primary key,
  session_id uuid not null references public.exam_sessions,
  seq bigint not null,
  kind text not null,
  detail jsonb not null default '{}',
  body text not null, -- canonical JSON of the entry without its hash
  at timestamptz not null default now(),
  prev_hash bytea not null,
  hash bytea not null,
  unique (session_id, seq)
);

create table public.exports (
  id bigserial primary key,
  document_id uuid not null references public.documents on delete cascade,
  format text not null,
  storage_path text,
  sha256 bytea,
  created_at timestamptz not null default now()
);

-- ======================================================================== hashing
create function app_private.genesis() returns bytea language sql immutable set search_path = '' as
$$ select decode(repeat('00', 32), 'hex') $$;

-- sha256(prevHash + JSON.stringify({seq, ts, layer, source, kind, text})), as in ledger.ts
create function app_private.ledger_hash(prev bytea, seq bigint, ts bigint, layer text, source text, kind text, words text)
returns bytea language sql immutable set search_path = '' as $$
  select sha256(convert_to(
    encode(prev, 'hex') || '{"seq":' || seq || ',"ts":' || ts || ',"layer":' || to_json(layer)::text || ',"source":' || to_json(source)::text
    || ',"kind":' || to_json(kind)::text || ',"text":' || to_json(words)::text || '}', 'UTF8'))
$$;

create function app_private.body_hash(body text) returns bytea language sql immutable set search_path = '' as
$$ select sha256(convert_to(body, 'UTF8')) $$;

-- ======================================================================== append-only triggers
create function app_private.refuse() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'append_only: % on % is not allowed', tg_op, tg_table_name using errcode = 'restrict_violation';
end $$;

-- Deleting a practice document cascades to its logs (erasure). By the time the cascade reaches a row, its
-- document is gone; a delete aimed at the log itself still sees the document and is refused.
create function app_private.refuse_unless_cascade() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.documents d where d.id = old.document_id) then
    raise exception 'append_only: DELETE on % is not allowed', tg_table_name using errcode = 'restrict_violation';
  end if;
  return old;
end $$;

create trigger utterances_no_update before update on public.utterances for each row execute function app_private.refuse();
create trigger utterances_no_delete before delete on public.utterances for each row execute function app_private.refuse_unless_cascade();
create trigger utterances_no_truncate before truncate on public.utterances for each statement execute function app_private.refuse();
create trigger ops_no_update before update on public.ops for each row execute function app_private.refuse();
create trigger ops_no_delete before delete on public.ops for each row execute function app_private.refuse_unless_cascade();
create trigger ops_no_truncate before truncate on public.ops for each statement execute function app_private.refuse();
create trigger integrity_no_update before update on public.integrity_events for each row execute function app_private.refuse();
create trigger integrity_no_delete before delete on public.integrity_events for each row execute function app_private.refuse();
create trigger integrity_no_truncate before truncate on public.integrity_events for each statement execute function app_private.refuse();
create trigger revoked_no_update before update on public.revoked_policy_tokens for each row execute function app_private.refuse();
create trigger revoked_no_delete before delete on public.revoked_policy_tokens for each row execute function app_private.refuse();
create trigger revoked_no_truncate before truncate on public.revoked_policy_tokens for each statement execute function app_private.refuse();

-- ======================================================================== documents and sessions: the mode never changes
create function app_private.documents_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.mode <> 'practice' then
      raise exception 'immutable: an exam document cannot be deleted' using errcode = 'restrict_violation';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and (new.id, new.mode, new.owner_id) is distinct from (old.id, old.mode, old.owner_id)
     or tg_op = 'UPDATE' and (new.exam_session_id, new.question_id) is distinct from (old.exam_session_id, old.question_id) then
    raise exception 'immutable: document mode, owner and session are fixed' using errcode = 'restrict_violation';
  end if;
  if new.exam_session_id is not null and not exists (
      select 1 from public.exam_sessions s where s.id = new.exam_session_id and s.mode = new.mode and s.candidate_id = new.owner_id) then
    raise exception 'immutable: the document must have the mode and candidate of its session' using errcode = 'restrict_violation';
  end if;
  return new;
end $$;
create trigger documents_guard before insert or update or delete on public.documents for each row execute function app_private.documents_guard();
create trigger documents_no_truncate before truncate on public.documents for each statement execute function app_private.refuse();

create function app_private.sessions_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'immutable: an exam session cannot be deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'state: a session starts as a draft' using errcode = 'restrict_violation';
    end if;
    return new;
  end if;
  if (new.id, new.mode, new.candidate_id, new.exam_id) is distinct from (old.id, old.mode, old.candidate_id, old.exam_id) then
    raise exception 'immutable: session mode, candidate and exam are fixed' using errcode = 'restrict_violation';
  end if;
  if old.status in ('signed_off', 'void') then
    raise exception 'immutable: the session is closed' using errcode = 'restrict_violation';
  end if;
  if old.status not in ('draft', 'questions_approved') and new.compensatory_minutes <> old.compensatory_minutes then
    raise exception 'immutable: compensatory time is fixed once the exam has started' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (
      ('draft','questions_approved'), ('questions_approved','draft'), ('questions_approved','live'), ('live','paused'), ('live','time_up'),
      ('live','submitted'), ('paused','live'), ('time_up','live'), ('time_up','submitted'), ('submitted','signed_off'),
      ('draft','void'), ('questions_approved','void')) then
    raise exception 'state: % to % is not a legal step', old.status, new.status using errcode = 'restrict_violation';
  end if;
  return new;
end $$;
create trigger sessions_guard before insert or update or delete on public.exam_sessions for each row execute function app_private.sessions_guard();

-- ======================================================================== chain triggers
create function app_private.require_open(doc uuid) returns void language plpgsql security definer set search_path = '' as $$
declare st text; m text;
begin
  select d.mode, s.status into m, st from public.documents d left join public.exam_sessions s on s.id = d.exam_session_id
    where d.id = doc for update of d; -- serialises writers
  if m is null then
    raise exception 'append_only: no such document' using errcode = 'restrict_violation';
  end if;
  if m <> 'practice' and st is distinct from 'live' then
    raise exception 'session_closed: the exam is not open for input' using errcode = 'restrict_violation';
  end if;
end $$;

create function app_private.utterances_next() returns trigger language plpgsql security definer set search_path = '' as $$
declare last_seq int; last_hash bytea;
begin
  perform app_private.require_open(new.document_id);
  select u.seq, u.hash into last_seq, last_hash from public.utterances u where u.document_id = new.document_id order by u.seq desc limit 1;
  if new.seq <> coalesce(last_seq, 0) + 1 or new.prev_hash <> coalesce(last_hash, app_private.genesis())
     or new.hash <> app_private.ledger_hash(new.prev_hash, new.seq, new.ts_ms, new.input_layer, new.input_source, new.kind, new.text) then
    raise exception 'append_only: the ledger chain does not follow' using errcode = 'restrict_violation';
  end if;
  return new;
end $$;
create trigger utterances_next before insert on public.utterances for each row execute function app_private.utterances_next();

create function app_private.ops_next() returns trigger language plpgsql security definer set search_path = '' as $$
declare last_seq bigint; last_hash bytea; b jsonb := new.body::jsonb;
begin
  perform app_private.require_open(new.document_id);
  select o.seq, o.hash into last_seq, last_hash from public.ops o where o.document_id = new.document_id order by o.seq desc limit 1;
  if new.seq <> coalesce(last_seq, 0) + 1 or new.prev_hash <> coalesce(last_hash, app_private.genesis())
     or new.hash <> app_private.body_hash(new.body) then
    raise exception 'append_only: the op chain does not follow' using errcode = 'restrict_violation';
  end if;
  -- the columns are only a reading of the hashed body
  if (b ->> 'seq', b ->> 'prevHash', b ->> 'transform', b ->> 'actor', b ->> 'kind', b ->> 'target', b ->> 'group')
       is distinct from (new.seq::text, encode(new.prev_hash, 'hex'), new.transform_class, new.actor_kind, new.kind, new.target_node, new.grp::text)
     or b -> 'inverse' is distinct from new.inverse or b -> 'after' is distinct from new.after or b -> 'before' is distinct from new.before then
    raise exception 'append_only: the op does not match its hashed body' using errcode = 'restrict_violation';
  end if;
  return new;
end $$;
create trigger ops_next before insert on public.ops for each row execute function app_private.ops_next();

-- The exam guard: the last line of defence after the op validator. A missing document counts as an exam.
create function app_private.ops_exam_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare b jsonb := new.body::jsonb;
begin
  if coalesce((select d.mode from public.documents d where d.id = new.document_id), 'scribe') = 'practice' then
    return new;
  end if;
  if new.transform_class in ('T3', 'T4') then
    raise exception 'exam_guard: T3 and T4 are never allowed in an exam' using errcode = 'restrict_violation';
  end if;
  if new.transform_class not in ('T0', 'T1') or coalesce(b ->> 'transform', '') not in ('T0', 'T1')
     or coalesce(new.inverse ->> 'transform', '') not in ('T0', 'T1')
     or (b ? 'node' and coalesce(b #>> '{node,source,transform}', '') not in ('T0', 'T1')) then
    raise exception 'exam_guard: only T0 and T1 are allowed in an exam' using errcode = 'restrict_violation';
  end if;
  if new.actor_kind not in ('student', 'system') then
    raise exception 'exam_guard: this actor may not change an answer' using errcode = 'restrict_violation';
  end if;
  return new;
end $$;
create trigger ops_exam_guard before insert on public.ops for each row execute function app_private.ops_exam_guard();

create function app_private.integrity_next() returns trigger language plpgsql security definer set search_path = '' as $$
declare last_seq bigint; last_hash bytea; st text; b jsonb := new.body::jsonb;
begin
  select s.status into st from public.exam_sessions s where s.id = new.session_id for update;
  if st is null or st in ('signed_off', 'void') then
    raise exception 'append_only: the session is closed or missing' using errcode = 'restrict_violation';
  end if;
  select e.seq, e.hash into last_seq, last_hash from public.integrity_events e where e.session_id = new.session_id order by e.seq desc limit 1;
  if new.seq <> coalesce(last_seq, 0) + 1 or new.prev_hash <> coalesce(last_hash, app_private.genesis()) or new.hash <> app_private.body_hash(new.body)
     or (b ->> 'seq', b ->> 'prevHash', b ->> 'kind') is distinct from (new.seq::text, encode(new.prev_hash, 'hex'), new.kind)
     or b -> 'data' is distinct from new.detail then
    raise exception 'append_only: the session log chain does not follow' using errcode = 'restrict_violation';
  end if;
  return new;
end $$;
create trigger integrity_next before insert on public.integrity_events for each row execute function app_private.integrity_next();

-- practice-only features stay practice-only, whatever the caller
create function app_private.practice_only() returns trigger language plpgsql security definer set search_path = '' as $$
declare doc uuid := case tg_table_name when 'evidence_events' then (to_jsonb(new) ->> 'source_document')::uuid else (to_jsonb(new) ->> 'document_id')::uuid end;
begin
  if doc is not null and coalesce((select d.mode from public.documents d where d.id = doc), 'scribe') <> 'practice' then
    raise exception 'policy_forbidden: % is for practice documents only', tg_table_name using errcode = 'restrict_violation';
  end if;
  return new;
end $$;
create trigger defence_practice_only before insert or update on public.defence_turns for each row execute function app_private.practice_only();
create trigger evidence_practice_only before insert or update on public.evidence_events for each row execute function app_private.practice_only();

-- ======================================================================== who may see and write what
create function app_private.my_role() returns text language sql stable security definer set search_path = '' as
$$ select role from public.profiles where id = auth.uid() $$;
create function app_private.my_institution() returns uuid language sql stable security definer set search_path = '' as
$$ select institution_id from public.profiles where id = auth.uid() $$;

create function app_private.examines(session uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(app_private.my_role() = 'examiner' and exists (
    select 1 from public.exam_sessions s join public.exams e on e.id = s.exam_id
    where s.id = session and e.institution_id = app_private.my_institution()), false)
$$;

-- a candidate reads an exam document only while the sitting is under way
create function app_private.can_read_document(doc uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.documents d left join public.exam_sessions s on s.id = d.exam_session_id
    where d.id = doc and (
      (d.owner_id = auth.uid() and (d.mode = 'practice' or s.status in ('live', 'paused', 'time_up')))
      or (d.exam_session_id is not null and app_private.examines(d.exam_session_id))))
$$;

-- nobody but the owner appends, and in an exam only while it is live (the triggers check that again)
create function app_private.can_append(doc uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.documents d left join public.exam_sessions s on s.id = d.exam_session_id
    where d.id = doc and d.owner_id = auth.uid() and (d.mode = 'practice' or s.status = 'live'))
$$;

-- ======================================================================== the only write paths for the logs
create function public.append_utterance(p_document uuid, p_text text, p_client_seq bigint, p_layer text default 'L1',
  p_source text default 'keyboard text', p_kind text default 'dictation', p_lang text default null)
returns public.utterances language plpgsql security definer set search_path = '' as $$
declare r public.utterances; n int; prev bytea; ts bigint := floor(extract(epoch from clock_timestamp()) * 1000);
begin
  if not app_private.can_append(p_document) then
    raise exception 'policy_forbidden: you may not write to this document' using errcode = 'insufficient_privilege';
  end if;
  perform 1 from public.documents where id = p_document for update;
  select * into r from public.utterances where document_id = p_document and client_seq = p_client_seq;
  if found then
    if (r.text, r.input_layer, r.input_source, r.kind) is distinct from (p_text, p_layer, p_source, p_kind) then
      raise exception 'validation_error: this client_seq was used for other words' using errcode = 'unique_violation';
    end if;
    return r; -- a retry: never written twice
  end if;
  select u.seq, u.hash into n, prev from public.utterances u where u.document_id = p_document order by u.seq desc limit 1;
  n := coalesce(n, 0) + 1;
  prev := coalesce(prev, app_private.genesis());
  insert into public.utterances (document_id, seq, ts_ms, input_layer, input_source, kind, lang, text, client_seq, prev_hash, hash)
    values (p_document, n, ts, p_layer, p_source, p_kind, p_lang, p_text, p_client_seq, prev,
            app_private.ledger_hash(prev, n, ts, p_layer, p_source, p_kind, p_text))
    returning * into r;
  return r;
end $$;

-- p_body is the canonical JSON of the op without its hash (the gateway computes before and inverse).
-- Called directly by a signed-in candidate this keeps the chain, the mode, the exam window and the T3/T4 guard,
-- but not the gateway's citation check. Before a pilot, decide whether exam appends must come from the gateway only.
create function public.append_op(p_document uuid, p_base_seq bigint, p_body text, p_idempotency_key text)
returns public.ops language plpgsql security definer set search_path = '' as $$
declare r public.ops; head bigint; prev bytea; b jsonb := p_body::jsonb;
begin
  if not app_private.can_append(p_document) then
    raise exception 'policy_forbidden: you may not write to this document' using errcode = 'insufficient_privilege';
  end if;
  if b ->> 'actor' = 'examiner' then
    raise exception 'policy_forbidden: an op cannot claim to be the examiner''s' using errcode = 'insufficient_privilege';
  end if;
  perform 1 from public.documents where id = p_document for update;
  select * into r from public.ops where document_id = p_document and idempotency_key = p_idempotency_key;
  if found then
    if r.body <> p_body then
      raise exception 'validation_error: this key was used for another op' using errcode = 'unique_violation';
    end if;
    return r;
  end if;
  select o.seq, o.hash into head, prev from public.ops o where o.document_id = p_document order by o.seq desc limit 1;
  if p_base_seq <> coalesce(head, 0) then
    raise exception 'stale_base: the document is at %', coalesce(head, 0) using errcode = 'serialization_failure';
  end if;
  insert into public.ops (document_id, seq, grp, actor_kind, actor_id, kind, target_node, before, after, inverse, transform_class,
                          idempotency_key, body, prev_hash, hash)
    values (p_document, coalesce(head, 0) + 1, (b ->> 'group')::bigint, b ->> 'actor', auth.uid(), b ->> 'kind', b ->> 'target',
            b -> 'before', b -> 'after', b -> 'inverse', b ->> 'transform', p_idempotency_key, p_body,
            coalesce(prev, app_private.genesis()), app_private.body_hash(p_body))
    returning * into r;
  return r;
end $$;

-- ======================================================================== row-level security: every table, deny by default
do $$
declare t text;
begin
  for t in select tablename from pg_catalog.pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on all functions in schema public from public, anon;
revoke all on all functions in schema app_private from public, anon;
grant usage on schema app_private to authenticated; -- RLS policies call these helpers as the user
grant execute on function app_private.my_role(), app_private.my_institution(), app_private.examines(uuid),
  app_private.can_read_document(uuid), app_private.can_append(uuid) to authenticated;
grant execute on function public.append_utterance(uuid, text, bigint, text, text, text, text), public.append_op(uuid, bigint, text, text) to authenticated;

grant select on public.institutions, public.concepts, public.concept_edges, public.glossary_terms to authenticated;
create policy read_all on public.institutions for select to authenticated using (true);
create policy read_all on public.concepts for select to authenticated using (true);
create policy read_all on public.concept_edges for select to authenticated using (true);
create policy read_all on public.glossary_terms for select to authenticated using (true);

grant select on public.profiles to authenticated;
grant update (preferred_lang, kg_opt_in) on public.profiles to authenticated; -- never role or institution
create policy read_self on public.profiles for select to authenticated using (id = auth.uid());
create policy read_candidates on public.profiles for select to authenticated
  using (app_private.my_role() = 'examiner' and role = 'student' and institution_id = app_private.my_institution());
create policy update_self on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

grant select on public.guardian_consents to authenticated;
create policy read_own on public.guardian_consents for select to authenticated using (auth.uid() in (student_id, guardian_id));

grant select on public.exams to authenticated;
create policy read_examiner on public.exams for select to authenticated
  using (app_private.my_role() = 'examiner' and institution_id = app_private.my_institution());

grant select on public.exam_sessions to authenticated;
create policy read_own on public.exam_sessions for select to authenticated using (candidate_id = auth.uid());
create policy read_examiner on public.exam_sessions for select to authenticated using (app_private.examines(id));

grant select, insert, delete on public.documents to authenticated;
grant update (title, subject, lang_source, lang_render) on public.documents to authenticated;
create policy read_visible on public.documents for select to authenticated using (app_private.can_read_document(id) or (owner_id = auth.uid() and mode = 'practice'));
create policy insert_practice on public.documents for insert to authenticated with check (owner_id = auth.uid() and mode = 'practice' and exam_session_id is null);
create policy update_practice on public.documents for update to authenticated
  using (owner_id = auth.uid() and mode = 'practice') with check (owner_id = auth.uid() and mode = 'practice');
create policy delete_practice on public.documents for delete to authenticated using (owner_id = auth.uid() and mode = 'practice');

-- logs: readable with the document, writable only through the functions above
grant select on public.utterances, public.ops, public.nodes, public.node_sources, public.node_deps, public.claims, public.claim_links,
  public.clarifications, public.exports to authenticated;
create policy read_with_document on public.utterances for select to authenticated using (app_private.can_read_document(document_id));
create policy read_with_document on public.ops for select to authenticated using (app_private.can_read_document(document_id));
create policy read_with_document on public.nodes for select to authenticated using (app_private.can_read_document(document_id));
create policy read_with_document on public.node_sources for select to authenticated using (app_private.can_read_document(document_id));
create policy read_with_document on public.node_deps for select to authenticated using (app_private.can_read_document(document_id));
create policy read_with_document on public.claims for select to authenticated using (app_private.can_read_document(document_id));
create policy read_with_document on public.claim_links for select to authenticated using (app_private.can_read_document(document_id));
create policy read_with_document on public.clarifications for select to authenticated using (app_private.can_read_document(document_id));
create policy read_with_document on public.exports for select to authenticated using (app_private.can_read_document(document_id));

-- verdicts and oral defence are feedback, so a candidate never reads them for an exam document
grant select on public.validations, public.defence_turns to authenticated;
create policy read_practice on public.validations for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_id and d.owner_id = auth.uid() and d.mode = 'practice'));
create policy read_practice on public.defence_turns for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_id and d.owner_id = auth.uid() and d.mode = 'practice'));

grant select, delete on public.evidence_events to authenticated;
create policy own on public.evidence_events for select to authenticated using (user_id = auth.uid());
create policy delete_own on public.evidence_events for delete to authenticated using (user_id = auth.uid());

grant select on public.integrity_events to authenticated;
create policy read_examiner on public.integrity_events for select to authenticated using (app_private.examines(session_id));

-- revoked_policy_tokens: no policy and no grant, so only the service role sees it
