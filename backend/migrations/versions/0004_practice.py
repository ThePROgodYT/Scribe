"""Oral defence, the knowledge graph with its consent, and a role that erases an account.

Questions and feedback of an oral defence are the compiler's: scribe_app reads them, and deletes a session. The graph holds only what the
student put there, and nothing can be put there while the last consent is not a yes. What kind of evidence something is, and what it
quotes, is worked out by the database from its source.

scribe_eraser signs in by itself and owns nothing. It can close an account, and delete the rows of an account that is closed: no other
account's, and nothing else. No role of SCRIBE belongs to it.

Revision ID: 0004
"""
from alembic import op

from app.api_v1.rls import compiler_table, eraser_table, owned_table

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

TIMES = """created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1"""

CHECK_ROLE = """
do $$
declare r pg_catalog.pg_roles;
begin
  select * into r from pg_catalog.pg_roles where rolname = 'scribe_eraser';
  if not found then
    raise exception 'the role scribe_eraser does not exist: run the bootstrap again, or supabase/setup/003_scribe_eraser.sql, first';
  end if;
  if r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication or current_user = 'scribe_eraser'
     or exists (select 1 from pg_catalog.pg_auth_members m where m.member = r.oid)
     or exists (select 1 from pg_catalog.pg_auth_members m join pg_catalog.pg_roles u on u.oid = m.member
                where m.roleid = r.oid and u.rolname in ('scribe_app', 'scribe_owner', 'scribe_compiler')) then
    raise exception 'the role scribe_eraser could get around row security, or another role of SCRIBE could act as it';
  end if;
end $$
"""


def _parent(table: str, to: str = "documents", column: str = "document_id", name: str = "user_id") -> str:
    return f"constraint {table}_{name}_fkey foreign key (user_id, {column}) references scribe.{to} (user_id, id) on delete cascade"


# questions: what the compiler made of the document then, with the points of each. It never changes.
SESSIONS = f"""
create table scribe.defence_sessions (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null,
  document_id uuid not null,
  document_version integer not null,
  subject text not null constraint defence_sessions_subject_check check (char_length(subject) <= 40),
  engine text not null constraint defence_sessions_engine_check check (char_length(engine) <= 100),
  questions jsonb not null constraint defence_sessions_questions_check check (jsonb_typeof(questions) = 'array' and octet_length(questions::text) <= 65536),
  left_out jsonb not null constraint defence_sessions_left_out_check check (jsonb_typeof(left_out) = 'array' and octet_length(left_out::text) <= 16384),
  {TIMES},
  constraint defence_sessions_pkey primary key (user_id, id),
  {_parent('defence_sessions')}
)
"""

# text: exactly what the student gave. feedback: what the rules found in it, with the words they found it in. No score.
ANSWERS = f"""
create table scribe.defence_answers (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null,
  session_id uuid not null,
  question text not null constraint defence_answers_question_check check (char_length(question) <= 100),
  text text not null constraint defence_answers_text_check check (char_length(text) between 1 and 5000),
  language text not null constraint defence_answers_language_check check (language in ('en', 'ta', 'hi', 'te', 'ml', 'kn')),
  feedback jsonb not null constraint defence_answers_feedback_check check (jsonb_typeof(feedback) = 'object' and octet_length(feedback::text) <= 131072),
  engine text not null constraint defence_answers_engine_check check (char_length(engine) <= 100),
  {TIMES},
  constraint defence_answers_pkey primary key (user_id, id),
  {_parent('defence_answers', 'defence_sessions', 'session_id')}
)
"""

# Every yes and no, in order, with the notice it was given to. Without a row it is a no.
CONSENTS = f"""
create table scribe.consents (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null constraint consents_user_id_fkey references scribe.users (id) on delete cascade,
  what text not null constraint consents_what_check check (what = 'knowledge_graph'),
  number integer not null,
  granted boolean not null,
  notice text not null constraint consents_notice_check check (char_length(notice) between 1 and 40),
  {TIMES},
  constraint consents_pkey primary key (user_id, id),
  constraint consents_number_key unique (user_id, what, number)
)
"""

NODES = f"""
create table scribe.graph_nodes (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null constraint graph_nodes_user_id_fkey references scribe.users (id) on delete cascade,
  label text not null constraint graph_nodes_label_check check (char_length(label) between 1 and 120),
  subject text constraint graph_nodes_subject_check check (char_length(subject) <= 40),
  note text not null default '' constraint graph_nodes_note_check check (char_length(note) <= 2000),
  {TIMES},
  constraint graph_nodes_pkey primary key (user_id, id)
)
"""

# document_id, object_id: where the student saw the connection, when they said so.
EDGES = f"""
create table scribe.graph_edges (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null,
  from_node uuid not null,
  to_node uuid not null,
  kind text not null constraint graph_edges_kind_check check (kind in ('related', 'prerequisite', 'same_as')),
  note text not null default '' constraint graph_edges_note_check check (char_length(note) <= 300),
  document_id uuid,
  object_id uuid,
  {TIMES},
  constraint graph_edges_pkey primary key (user_id, id),
  {_parent('graph_edges', 'graph_nodes', 'from_node')},
  {_parent('graph_edges', 'graph_nodes', 'to_node', 'to_node')},
  {_parent('graph_edges', name='document_id')},
  constraint graph_edges_ends_check check (from_node <> to_node),
  constraint graph_edges_source_check check (object_id is null or document_id is not null)
)
"""

# The source is a document, an object of it, or an answer of a session about it. kind, title, words and verdict are the database's: what
# the source was when it was kept.
EVIDENCE = f"""
create table scribe.graph_evidence (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null,
  node_id uuid not null,
  document_id uuid not null,
  object_id uuid,
  session_id uuid,
  answer_id uuid,
  kind text not null constraint graph_evidence_kind_check check (kind in ('encountered', 'explained', 'demonstrated')),
  title text not null constraint graph_evidence_title_check check (char_length(title) <= 200),
  words text not null constraint graph_evidence_words_check check (char_length(words) <= 5000),
  verdict text constraint graph_evidence_verdict_check check (char_length(verdict) <= 20),
  {TIMES},
  constraint graph_evidence_pkey primary key (user_id, id),
  {_parent('graph_evidence', 'graph_nodes', 'node_id')},
  {_parent('graph_evidence', name='document_id')},
  {_parent('graph_evidence', 'defence_sessions', 'session_id', 'session_id')},
  {_parent('graph_evidence', 'defence_answers', 'answer_id', 'answer_id')},
  constraint graph_evidence_source_check check ((session_id is null) = (answer_id is null) and (object_id is null or answer_id is null))
)
"""

LIMIT = """
create function scribe.row_limit() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
declare n bigint;
begin
  if current_user = 'scribe_app' then
    perform 1 from scribe.users u where u.id = new.user_id for no key update;  -- one at a time, so that the count is right
  end if;
  execute format('select count(*) from scribe.%I where user_id = $1', tg_table_name) into n using new.user_id;
  if n >= tg_argv[0]::integer then
    raise exception 'too many rows' using errcode = tg_argv[1];
  end if;
  return new;
end $$
"""

# A no is always taken, however many there were.
RECORD_CONSENT = """
create function scribe.record_consent() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'a consent never changes' using errcode = 'insufficient_privilege';
  end if;
  perform 1 from scribe.users u where u.id = new.user_id for no key update;
  select coalesce(max(c.number), 0) + 1 into new.number from scribe.consents c where c.user_id = new.user_id and c.what = new.what;
  if new.granted and new.number > 200 then
    raise exception 'too many consents' using errcode = 'SCL05';
  end if;
  return new;
end $$
"""

# Whether the current user's last word on the knowledge graph was yes.
GRAPH_ON = """
create function scribe.graph_on() returns boolean language sql stable parallel safe
return coalesce((select c.granted from scribe.consents c where c.user_id = scribe.current_user_id() and c.what = 'knowledge_graph'
  order by c.number desc limit 1), false)
"""

# The policy with graph_on() sees what was there when the statement began. This waits for a no that is on its way, and looks again.
GRAPH_OPEN = """
create function scribe.graph_open() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if current_user = 'scribe_app' then
    perform 1 from scribe.users u where u.id = new.user_id for no key update;
    if not scribe.graph_on() then
      raise exception 'there is no consent' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$
"""

# encountered: the student met it in a document or an object of theirs. explained: their own answer of an oral defence, in which the rules
# found a point. demonstrated: an object of theirs that a checker says is Verified, with nothing in it by an AI and no T3 or T4.
EVIDENCE_OF = """
create function scribe.evidence_of() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
declare o scribe.objects; a scribe.defence_answers;
begin
  if current_user <> 'scribe_app' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    new.kind := old.kind;
    new.title := old.title;
    new.words := old.words;
    new.verdict := old.verdict;
    return new;
  end if;
  new.kind := 'encountered';
  new.words := '';
  new.verdict := null;
  select d.title into new.title from scribe.documents d where d.user_id = new.user_id and d.id = new.document_id;
  if found and new.object_id is not null then
    select x.* into o from scribe.objects x where x.user_id = new.user_id and x.document_id = new.document_id and x.id = new.object_id for share;
    if not found then
      raise exception 'no such object' using errcode = 'foreign_key_violation';
    end if;
    new.title := coalesce(nullif(o.title, ''), new.title);
    new.verdict := o.verdict;
    if o.verdict = 'verified' and o.actor <> 'ai_proposal' and coalesce(o.transform, 'T3') not in ('T3', 'T4') then
      new.kind := 'demonstrated';
    end if;
  elsif found and new.answer_id is not null then
    select x.* into a from scribe.defence_answers x join scribe.defence_sessions s on s.user_id = x.user_id and s.id = x.session_id
      where x.user_id = new.user_id and x.id = new.answer_id and x.session_id = new.session_id and s.document_id = new.document_id;
    if not found then
      raise exception 'no such answer' using errcode = 'foreign_key_violation';
    end if;
    new.words := a.text;
    if jsonb_path_exists(a.feedback, 'strict $.points[*] ? (@.present == true)', silent => true) then
      new.kind := 'explained';
    end if;
  end if;
  new.title := coalesce(new.title, '');
  return new;
end $$
"""

# A policy looks at what was there when its statement began, so a write that waited for the closing of its account would pass it. This comes
# after the foreign key to the user has been checked, which takes a lock that closing (for update) cannot go past, in either direction: a
# row that is let through is there for the eraser to see, and one that is not waited for too long.
STILL_OPEN = """
create function scribe.still_open() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if current_user in ('scribe_app', 'scribe_compiler')
     and not exists (select 1 from scribe.users u where u.id = new.user_id and u.deleted_at is null) then
    raise exception 'the account is closed' using errcode = 'insufficient_privilege';
  end if;
  return null;
end $$
"""

TABLES = ("graph_evidence", "graph_edges", "graph_nodes", "consents", "defence_answers", "defence_sessions")
FUNCTIONS = ("evidence_of()", "graph_open()", "row_limit()", "record_consent()", "still_open()")
ERASED = ("documents", "user_preferences", "idempotency_keys", "consents", "graph_nodes")  # what hangs on them goes with them
WITH_CONSENT = "user_id = scribe.current_user_id() and scribe.graph_on()"


def _touch(table: str, *fixed: str) -> str:
    return f"create trigger touch_row before insert or update on scribe.{table} for each row execute function scribe.touch_row({', '.join(f'{x!r}' for x in ('id', 'user_id', *fixed))})"


def _limit(table: str, most: int, code: str) -> str:
    return f"create trigger a_limit before insert on scribe.{table} for each row execute function scribe.row_limit('{most}', '{code}')"


def _with_consent(table: str) -> list[str]:
    return [f"create trigger consent before insert or update on scribe.{table} for each row execute function scribe.graph_open()",
            f"create policy consented_insert on scribe.{table} as restrictive for insert to scribe_app with check ({WITH_CONSENT})",
            f"create policy consented_update on scribe.{table} as restrictive for update to scribe_app using ({WITH_CONSENT}) with check ({WITH_CONSENT})"]


def upgrade() -> None:
    for sql in (
        CHECK_ROLE,
        SESSIONS,
        ANSWERS,
        CONSENTS,
        NODES,
        EDGES,
        EVIDENCE,
        "create index defence_sessions_document on scribe.defence_sessions (user_id, document_id)",
        "create index defence_answers_session on scribe.defence_answers (user_id, session_id)",
        "create index graph_edges_from on scribe.graph_edges (user_id, from_node)",
        "create index graph_edges_to on scribe.graph_edges (user_id, to_node)",
        "create index graph_edges_document on scribe.graph_edges (user_id, document_id)",
        "create index graph_evidence_node on scribe.graph_evidence (user_id, node_id)",
        "create index graph_evidence_document on scribe.graph_evidence (user_id, document_id)",
        "create index graph_evidence_session on scribe.graph_evidence (user_id, session_id)",
        "create index graph_evidence_answer on scribe.graph_evidence (user_id, answer_id)",
        LIMIT,
        RECORD_CONSENT,
        GRAPH_ON,
        GRAPH_OPEN,
        EVIDENCE_OF,
        STILL_OPEN,
        "revoke all on function " + ", ".join(f"scribe.{f}" for f in (*FUNCTIONS, "graph_on()")) + " from public",
        _limit("defence_sessions", 300, "SCL06"),
        _limit("defence_answers", 5000, "SCL07"),
        _limit("graph_nodes", 500, "SCL08"),
        _limit("graph_edges", 2000, "SCL09"),
        _limit("graph_evidence", 2000, "SCL10"),
        "create trigger record before insert or update on scribe.consents for each row execute function scribe.record_consent()",
        "create trigger evidence before insert or update on scribe.graph_evidence for each row execute function scribe.evidence_of()",
        _touch("defence_sessions", "document_id", "document_version", "subject", "engine", "questions", "left_out"),
        _touch("defence_answers", "session_id", "question", "text", "language", "feedback", "engine"),
        _touch("consents"),
        _touch("graph_nodes"),
        _touch("graph_edges", "kind", "document_id", "object_id"),
        _touch("graph_evidence", "document_id", "object_id", "session_id", "answer_id"),
        *owned_table("defence_sessions", "user_id", delete=True),
        *owned_table("defence_answers", "user_id"),
        *owned_table("consents", "user_id", insert="user_id, what, granted, notice"),
        *owned_table("graph_nodes", "user_id", insert="id, user_id, label, subject, note", update="label, subject, note", delete=True),
        *owned_table("graph_edges", "user_id", insert="id, user_id, from_node, to_node, kind, note, document_id, object_id", update="from_node, to_node", delete=True),
        *owned_table("graph_evidence", "user_id", insert="id, user_id, node_id, document_id, object_id, session_id, answer_id", update="node_id", delete=True),
        *(x for t in ("graph_nodes", "graph_edges", "graph_evidence") for x in _with_consent(t)),
        "grant execute on function scribe.graph_on() to scribe_app",
        *compiler_table("defence_sessions", "user_id", insert="id, user_id, document_id, document_version, subject, engine, questions, left_out"),
        *compiler_table("defence_answers", "user_id", insert="id, user_id, session_id, question, text, language, feedback, engine"),
        # the eraser: it closes an account, and then that account's rows are all it can delete
        # triggers of one kind run in the order of their names, and the foreign key's is RI_ConstraintTrigger_...
        *(f"create trigger z_still_open after insert on scribe.{t} for each row execute function scribe.still_open()" for t in ERASED),
        "grant usage on schema scribe to scribe_eraser",
        "grant select on scribe.alembic_version to scribe_eraser",
        "grant execute on function scribe.current_user_id() to scribe_eraser",
        "create policy eraser_select on scribe.users for select to scribe_eraser using (id = scribe.current_user_id())",
        # a closed one too, so that it can be locked; never opened again
        "create policy eraser_close on scribe.users for update to scribe_eraser using (id = scribe.current_user_id()) "
        "with check (id = scribe.current_user_id() and deleted_at is not null)",
        "grant select (id, deleted_at, version), update (deleted_at, display_name) on scribe.users to scribe_eraser",
        *(x for t in ERASED for x in eraser_table(t, "user_id")),
    ):
        op.execute(sql)


def downgrade() -> None:
    for sql in (
        *(f"drop trigger z_still_open on scribe.{t}" for t in ERASED),
        *(f"drop policy eraser_{p} on scribe.{t}" for t in ERASED if t not in TABLES for p in ("closed", "select", "delete")),
        *(f"drop policy eraser_{p} on scribe.users" for p in ("select", "close")),
        *(f"drop table scribe.{t}" for t in TABLES[:3]),
        "drop function scribe.graph_on()",  # it reads the next table
        *(f"drop table scribe.{t}" for t in TABLES[3:]),
        *(f"drop function scribe.{f}" for f in FUNCTIONS),
        *(f"revoke all on scribe.{t} from scribe_eraser" for t in ("users", "documents", "user_preferences", "idempotency_keys", "alembic_version")),
        "revoke all on function scribe.current_user_id() from scribe_eraser",
        "revoke all on schema scribe from scribe_eraser",
    ):
        op.execute(sql)
