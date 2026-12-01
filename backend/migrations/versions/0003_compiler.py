"""The compiler: a role of its own that alone writes verdicts, classes, makers, sources and the engine's nodes.

scribe_compiler signs in by itself, owns nothing and belongs to no role, and no role belongs to it; scribe_app cannot become it. It
works under the same row security as scribe_app, and may not change what the student wrote: it adds words, and replaces the objects
that it made itself.

Revision ID: 0003
"""
from alembic import op

from app.api_v1.rls import compiler_table, owned_table

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

TIMES = """created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1"""

CHECK_ROLE = """
do $$
declare r pg_catalog.pg_roles;
begin
  select * into r from pg_catalog.pg_roles where rolname = 'scribe_compiler';
  if not found then
    raise exception 'the role scribe_compiler does not exist: run the bootstrap again, or supabase/setup/002_scribe_compiler.sql, first';
  end if;
  if r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication or current_user = 'scribe_compiler'
     or exists (select 1 from pg_catalog.pg_auth_members m where m.member = r.oid)
     or exists (select 1 from pg_catalog.pg_auth_members m join pg_catalog.pg_roles u on u.oid = m.member
                where m.roleid = r.oid and u.rolname in ('scribe_app', 'scribe_owner')) then
    raise exception 'the role scribe_compiler could get around row security, or another role of SCRIBE could act as it';
  end if;
end $$
"""

# kind: how the words were given (the Layer A kinds). about: what a command or an answer was given to. given: typed, or written by
# SCRIBE for a button the student pressed. locked: the Semantic Lock at that moment, so that the words mean the same when read again.
WORDS = """
alter table scribe.document_words
  add column kind text not null default 'dictation' constraint document_words_kind_check check (kind in ('dictation', 'command', 'answer')),
  add column about text constraint document_words_about_check check (char_length(about) <= 300),
  add column given text not null default 'words' constraint document_words_given_check check (given in ('words', 'button')),
  add column locked boolean
"""

# words_used: the words that the objects of a version come from. An undone command or answer is not among them.
VERSIONS = """
alter table scribe.versions
  add column words_used integer[] not null default '{}',
  drop constraint versions_action_check,
  add constraint versions_action_check check (action in ('created', 'duplicated', 'object_added', 'object_changed', 'object_removed',
    'objects_reordered', 'undone', 'redone', 'restored', 'compiled', 'edited', 'answered', 'decided'))
"""
OLD_ACTIONS = """
alter table scribe.versions
  drop constraint versions_action_check,
  drop column words_used,
  add constraint versions_action_check check (action in ('created', 'duplicated', 'object_added', 'object_changed', 'object_removed',
    'objects_reordered', 'undone', 'redone', 'restored'))
"""
# What scribe_app may say a version is for. The others are the compiler's.
APP_ACTIONS = ("create policy app_actions on scribe.versions as restrictive for insert to scribe_app with check (user_id = scribe.current_user_id() and action in "
               "('created', 'duplicated', 'object_added', 'object_changed', 'object_removed', 'objects_reordered', 'undone', 'redone', 'restored'))")

# The last answer of the compiler about a document: what was read, what was not and why, questions, changes of wording.
COMPILATIONS = f"""
create table scribe.compilations (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null,
  document_id uuid not null,
  state integer not null,
  words integer not null,
  engine text not null constraint compilations_engine_check check (char_length(engine) <= 100),
  result jsonb not null constraint compilations_result_check check (jsonb_typeof(result) = 'object' and octet_length(result::text) <= 1048576),
  {TIMES},
  constraint compilations_pkey primary key (user_id, id),
  constraint compilations_user_id_fkey foreign key (user_id, document_id) references scribe.documents (user_id, id) on delete cascade,
  constraint compilations_document_id_key unique (user_id, document_id)
)
"""

# What an AI answered about unread words. It is held here, and is not part of the document unless the student picks one.
# texts: the readings as compared with what is written later, so that an AI's words do not become the student's by being typed again.
READINGS = f"""
create table scribe.readings (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null,
  document_id uuid not null,
  object_key text not null constraint readings_object_key_check check (char_length(object_key) <= 300),
  words text not null constraint readings_words_check check (char_length(words) <= 1000),
  candidates jsonb not null constraint readings_candidates_check check (jsonb_typeof(candidates) = 'array' and octet_length(candidates::text) <= 131072),
  shown jsonb not null constraint readings_shown_check check (jsonb_typeof(shown) = 'array' and octet_length(shown::text) <= 65536),
  texts text[] not null default '{{}}' constraint readings_texts_check check (cardinality(texts) <= 12),
  model text constraint readings_model_check check (char_length(model) <= 80),
  status text not null default 'held' constraint readings_status_check check (status in ('held', 'rejected')),
  {TIMES},
  constraint readings_pkey primary key (user_id, id),
  constraint readings_user_id_fkey foreign key (user_id, document_id) references scribe.documents (user_id, id) on delete cascade
)
"""

# For comparing: without spaces, case, and the signs that change nothing. Brackets and braces stay: they do.
PLAIN = r"""
create function scribe.plain_words(t text) returns text language sql immutable parallel safe
return lower(regexp_replace(t, '\\left|\\right|\\,|[[:space:]$]', '', 'g'))
"""

SET_LOCK = """
create function scribe.set_lock() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if new.locked is null then
    select d.semantic_lock into new.locked from scribe.documents d where d.user_id = new.user_id and d.id = new.document_id;
  end if;
  return new;
end $$
"""

# The words a version comes from: what the compiler says of its own; what the state held that was gone back to; otherwise as before.
WORDS_USED = """
create function scribe.words_used() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if current_user = 'scribe_compiler' and new.action in ('compiled', 'edited', 'answered', 'decided') then
    return new;
  end if;
  if new.action in ('undone', 'redone') then
    select v.words_used into new.words_used from scribe.versions v
      where v.user_id = new.user_id and v.document_id = new.document_id and v.state = new.state order by v.number desc limit 1;
  elsif new.action = 'restored' then
    select v.words_used into new.words_used from scribe.versions v where v.user_id = new.user_id and v.document_id = new.document_id and v.number = new.target;
  elsif new.action = 'duplicated' then
    select v.words_used into new.words_used from scribe.objects o join scribe.versions v on v.user_id = o.user_id and v.id = o.from_version
      where o.user_id = new.user_id and o.document_id = new.document_id limit 1;
  else
    select v.words_used into new.words_used from scribe.versions v
      where v.user_id = new.user_id and v.document_id = new.document_id and v.number = new.number - 1;
  end if;
  new.words_used := coalesce(new.words_used, '{}');
  return new;
end $$
"""

# An object whose words are an AI's reading is an AI's object, whoever writes it: T4, by an AI, unchecked. It compares whole texts, and
# longer ones inside a text; other words for the same thing are not seen.
ORIGIN = """
create function scribe.object_origin() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if new.actor = 'ai_proposal' or (tg_op = 'UPDATE' and current_user = 'scribe_app' and new.payload is not distinct from old.payload) then
    return new;
  end if;
  if exists (select 1 from scribe.readings r, unnest(r.texts) t,
               (select scribe.plain_words(x #>> '{}') as p from jsonb_path_query(new.payload, 'strict $.**') x where jsonb_typeof(x) = 'string') said
             where r.user_id = new.user_id and (said.p = t or (char_length(t) >= 8 and position(t in said.p) > 0))) then
    new.actor := 'ai_proposal';
    new.transform := 'T4';
    new.verdict := 'unchecked';
    new.validation_state := 'needs-review';
    new.checks := '[{"checker": "origin@1", "verdict": "unchecked", "detail": "These words are a reading that an AI suggested. Nothing has checked them."}]';
  end if;
  return new;
end $$
"""

# A verdict does not outlive what it was about. When the student changes or removes an object by hand, whatever was derived from it is
# no longer checked. air.depends names what an object was derived from; an object changed by hand has no air any more.
STALE_OBJECT = """
create function scribe.stale_object() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if current_user = 'scribe_app' and tg_op = 'UPDATE' and new.air is not null and (new.verdict <> 'unchecked' or new.validation_state <> 'not-validated')
     and jsonb_array_length(coalesce(new.air -> 'depends', '[]')) > 0
     and exists (select 1 from jsonb_array_elements_text(new.air -> 'depends') d where not exists (
       select 1 from scribe.objects o where o.user_id = new.user_id and o.document_id = new.document_id and o.air ->> 'key' = d)) then
    new.validation_state := 'needs-review';
    new.verdict := 'unchecked';
    new.checks := '[{"checker": "dag.upstream-changed@1", "verdict": "unchecked", "detail": "Something this was derived from was changed or removed by hand, so what was checked is no longer there."}]';
  end if;
  return new;
end $$
"""
CASCADE = """
create function scribe.cascade_stale() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if current_user = 'scribe_app' and pg_trigger_depth() = 1 then
    update scribe.objects o set position = o.position from (select distinct c.user_id, c.document_id from changed c where c.air is not null) c
      where o.user_id = c.user_id and o.document_id = c.document_id and o.air is not null
        and (o.verdict <> 'unchecked' or o.validation_state <> 'not-validated') and jsonb_array_length(coalesce(o.air -> 'depends', '[]')) > 0;
  end if;
  return null;
end $$
"""

FUNCTIONS = ("set_lock()", "words_used()", "object_origin()", "stale_object()", "cascade_stale()")
NOW = "{0} = scribe.current_user_id() and deleted_at is null"


def _touch(table: str) -> str:
    return f"create trigger touch_row before insert or update on scribe.{table} for each row execute function scribe.touch_row('id', 'user_id', 'document_id')"


def upgrade() -> None:
    for sql in (
        CHECK_ROLE,
        "alter table scribe.documents add column semantic_lock boolean not null default true, add column words_read integer not null default 0",
        WORDS,
        VERSIONS,
        "alter table scribe.objects add constraint objects_ai_check check (verdict not in ('verified', 'consistent') "
        "or (transform is distinct from 'T4' and (verdict = 'consistent' or actor <> 'ai_proposal')))",
        COMPILATIONS,
        READINGS,
        "create index readings_document on scribe.readings (user_id, document_id)",
        PLAIN,
        SET_LOCK,
        WORDS_USED,
        ORIGIN,
        STALE_OBJECT,
        CASCADE,
        "revoke all on function scribe.plain_words(text), " + ", ".join(f"scribe.{f}" for f in FUNCTIONS) + " from public",
        # triggers of one kind run in the order of their names: guard (0002), origin, stale, touch_row; record (0002), then words_used
        "create trigger lock before insert on scribe.document_words for each row execute function scribe.set_lock()",
        "create trigger words_used before insert on scribe.versions for each row execute function scribe.words_used()",
        "create trigger origin before insert or update on scribe.objects for each row execute function scribe.object_origin()",
        "create trigger stale before update on scribe.objects for each row execute function scribe.stale_object()",
        "create trigger cascade_update after update on scribe.objects referencing old table as changed for each statement execute function scribe.cascade_stale()",
        "create trigger cascade_delete after delete on scribe.objects referencing old table as changed for each statement execute function scribe.cascade_stale()",
        _touch("compilations"),
        _touch("readings"),
        # the app: what is new in its own tables, and to read the compiler's
        "grant insert (semantic_lock, words_read), update (semantic_lock) on scribe.documents to scribe_app",  # words_read: for a duplicate
        "grant insert (kind, about, given, locked) on scribe.document_words to scribe_app",
        APP_ACTIONS,
        *owned_table("compilations", "user_id"),
        *owned_table("readings", "user_id"),
        "grant execute on function scribe.plain_words(text) to scribe_app",
        # the compiler
        "grant usage on schema scribe to scribe_compiler",
        "grant select on scribe.alembic_version to scribe_compiler",
        "grant execute on function scribe.current_user_id(), scribe.plain_words(text) to scribe_compiler",
        "create policy compiler_select on scribe.users for select to scribe_compiler using (id = scribe.current_user_id() and deleted_at is null)",
        "grant select (id, deleted_at) on scribe.users to scribe_compiler",
        *compiler_table("documents", "user_id", update="words_read"),
        *compiler_table("document_words", "user_id", insert="user_id, document_id, text, language, kind, about, given"),
        *compiler_table("objects", "user_id", insert="id, user_id, document_id, kind, title, description, payload, spoken_names, position, source, transform, actor, "
                        "validation_state, verdict, checks, air", update="position, source, transform, actor, validation_state, verdict, checks, air", delete=True),
        *compiler_table("versions", "user_id", insert="user_id, document_id, action, object_id, words_used", delete=True),
        *compiler_table("idempotency_keys", "user_id", insert="user_id, key, request_hash, document_id, object_id", delete=True),
        *compiler_table("compilations", "user_id", insert="user_id, document_id, state, words, engine, result", update="state, words, engine, result"),
        *compiler_table("readings", "user_id", insert="id, user_id, document_id, object_key, words, candidates, shown, texts, model", update="status"),
        # it may remove only what it made: an object of the student's has no air
        "create policy compiler_own on scribe.objects as restrictive for delete to scribe_compiler using (user_id = scribe.current_user_id() and air is not null)",
        "create policy compiler_actions on scribe.versions as restrictive for insert to scribe_compiler with check (user_id = scribe.current_user_id() and action in "
        "('compiled', 'edited', 'answered', 'decided'))",
        "create policy compiler_words on scribe.document_words as restrictive for insert to scribe_compiler with check (user_id = scribe.current_user_id() and kind in "
        "('command', 'answer'))",
    ):
        op.execute(sql)


def downgrade() -> None:
    for sql in (
        # versions that this migration's actions made would not fit the old list: they stay, under the name that fits best
        "alter table scribe.versions no force row level security, disable trigger user",
        "update scribe.versions set action = 'object_changed' where action in ('compiled', 'edited', 'answered', 'decided')",
        "alter table scribe.versions enable trigger user, force row level security",
        "drop table scribe.compilations",
        "drop table scribe.readings",
        "drop trigger lock on scribe.document_words",
        "drop trigger words_used on scribe.versions",
        *(f"drop trigger {t} on scribe.objects" for t in ("origin", "stale", "cascade_update", "cascade_delete")),
        *(f"drop function scribe.{f}" for f in FUNCTIONS),
        "drop function scribe.plain_words(text)",
        "drop policy app_actions on scribe.versions",
        "drop policy compiler_own on scribe.objects",
        "drop policy compiler_actions on scribe.versions",
        "drop policy compiler_words on scribe.document_words",
        *(f"drop policy {p} on scribe.{t}" for t, ps in (
            ("users", ("select",)), ("documents", ("active", "select", "update")), ("document_words", ("active", "select", "insert")),
            ("objects", ("active", "select", "insert", "update", "delete")), ("versions", ("active", "select", "insert", "delete")),
            ("idempotency_keys", ("active", "select", "insert", "delete"))) for p in (f"compiler_{x}" for x in ps)),
        "revoke all on all tables in schema scribe from scribe_compiler",
        *(f"revoke all on scribe.{t} from scribe_compiler" for t in ("users", "documents", "document_words", "objects", "versions", "idempotency_keys")),
        "revoke all on function scribe.current_user_id() from scribe_compiler",
        "revoke all on schema scribe from scribe_compiler",
        "alter table scribe.objects drop constraint objects_ai_check",
        OLD_ACTIONS,
        "alter table scribe.document_words drop column kind, drop column about, drop column given, drop column locked",
        "alter table scribe.documents drop column semantic_lock, drop column words_read",
    ):
        op.execute(sql)
