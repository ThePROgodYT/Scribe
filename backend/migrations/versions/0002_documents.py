"""Documents, their original words, objects and history, with row level security.

Every key starts with the owner: an id of another user neither clashes with one of mine nor says whether it exists (keys
are checked past row security), and a child can only hang on a document of the same owner.

Revision ID: 0002
"""
from alembic import op

from app.api_v1.rls import only_from_bin, owned_table

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

TIMES = """created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1"""
LANGUAGE = "text not null default 'en' constraint {0}_language_check check (language in ('en', 'ta', 'hi', 'te', 'ml', 'kn'))"


def _parent(table: str) -> str:
    return (f"constraint {table}_pkey primary key (user_id, id),\n  constraint {table}_user_id_fkey foreign key (user_id, document_id) "
            "references scribe.documents (user_id, id) on delete cascade")


# mode: practice only. An exam answer is never kept here (docs/m12-plan.md), whatever the service does.
DOCUMENTS = f"""
create table scribe.documents (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null constraint documents_user_id_fkey references scribe.users (id) on delete cascade,
  title text not null constraint documents_title_check check (char_length(title) between 1 and 200),
  subject text not null constraint documents_subject_check check (subject in ('mathematics', 'physics', 'chemistry', 'biology', 'computer-science',
    'engineering', 'music', 'humanities', 'geography')),
  language {LANGUAGE.format('documents')},
  status text not null default 'draft' constraint documents_status_check check (status in ('draft', 'ready', 'needs-review')),
  favourite boolean not null default false,
  mode text not null default 'practice' constraint documents_mode_check check (mode = 'practice'),
  {TIMES},
  deleted_at timestamptz,
  constraint documents_pkey primary key (user_id, id)
)
"""

# The words as received. units: their length in UTF-16 code units, which is what spans count (as JavaScript does).
WORDS = f"""
create table scribe.document_words (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null,
  document_id uuid not null,
  seq integer not null,
  text text not null constraint document_words_text_check check (char_length(text) between 1 and 20000),
  units integer not null,
  language {LANGUAGE.format('document_words')},
  {TIMES},
  {_parent('document_words')},
  constraint document_words_seq_key unique (user_id, document_id, seq)
)
"""

# source: a list of {id: words.seq, span: [start, end]}. air: the compiler's node behind the payload. Both, with the verdict, the
# transform class and the maker, are columns that scribe_app may not write.
OBJECTS = f"""
create table scribe.objects (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null,
  document_id uuid not null,
  kind text not null constraint objects_kind_check check (kind in ('paragraph', 'heading', 'list', 'equation', 'diagram', 'graph', 'code', 'music', 'label')),
  title text not null default '' constraint objects_title_check check (char_length(title) <= 200),
  description text not null default '' constraint objects_description_check check (char_length(description) <= 2000),
  payload jsonb not null constraint objects_payload_check check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 131072),
  spoken_names text[] not null default '{{}}' constraint objects_spoken_names_check check (cardinality(spoken_names) <= 10),
  position integer not null constraint objects_position_check check (position between 1 and 1000),
  source jsonb not null default '[]' constraint objects_source_check check (jsonb_typeof(source) = 'array'),
  transform text constraint objects_transform_check check (transform in ('T0', 'T1', 'T2', 'T3', 'T4')),
  actor text not null default 'student' constraint objects_actor_check check (actor in ('student', 'system', 'ai_proposal')),
  validation_state text not null default 'not-validated' constraint objects_validation_state_check
    check (validation_state in ('consistent', 'needs-review', 'inconsistent', 'not-validated')),
  verdict text not null default 'unchecked' constraint objects_verdict_check check (verdict in ('verified', 'consistent', 'unchecked', 'conflict', 'invalid')),
  checks jsonb not null default '[]' constraint objects_checks_check check (jsonb_typeof(checks) = 'array' and octet_length(checks::text) <= 65536),
  air jsonb constraint objects_air_check check (jsonb_typeof(air) = 'object' and octet_length(air::text) <= 131072),
  from_version uuid,
  from_object uuid,
  {TIMES},
  {_parent('objects')},
  constraint objects_position_key unique (user_id, document_id, position) deferrable initially deferred,
  constraint objects_agree_check check (case validation_state when 'consistent' then verdict in ('verified', 'consistent')
    when 'inconsistent' then verdict in ('conflict', 'invalid') when 'not-validated' then verdict = 'unchecked' else true end)
)
"""

# state: the number of the version whose objects these are (its own for an edit; an older one after undo and redo).
# undo_to: the state that undo goes back to. redo: the states that redo goes forward to, the next one last.
VERSIONS = f"""
create table scribe.versions (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null,
  document_id uuid not null,
  number integer not null,
  action text not null constraint versions_action_check check (action in ('created', 'duplicated', 'object_added', 'object_changed', 'object_removed',
    'objects_reordered', 'undone', 'redone', 'restored')),
  object_id uuid,
  target integer,
  title text not null,
  snapshot jsonb not null,
  object_count integer not null,
  bytes integer not null,
  state integer not null,
  undo_to integer,
  redo integer[] not null,
  {TIMES},
  {_parent('versions')},
  constraint versions_number_key unique (user_id, document_id, number)
)
"""

# No foreign key to the document: a key that was used stays used after its document is deleted.
KEYS = f"""
create table scribe.idempotency_keys (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null constraint idempotency_keys_user_id_fkey references scribe.users (id) on delete cascade,
  key text not null constraint idempotency_keys_key_check check (char_length(key) between 1 and 128),
  request_hash text not null constraint idempotency_keys_request_hash_check check (char_length(request_hash) <= 64),
  document_id uuid not null,
  object_id uuid,
  {TIMES},
  constraint idempotency_keys_pkey primary key (user_id, id),
  constraint idempotency_keys_key_key unique (user_id, key)
)
"""

# The functions below run as whoever caused them, so under the same row security, and see only that user's rows. A row that its
# owner could not write is passed on for the policy or the key to refuse, so that the refusal is always the same one.
# In a delete that cascades, the document is already gone.

LIMIT_DOCUMENTS = """
create function scribe.document_limits() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    if new.deleted_at is not null then
      new.deleted_at := coalesce(old.deleted_at, now());
    end if;
    return new;
  end if;
  perform 1 from scribe.users u where u.id = new.user_id for no key update;  -- one at a time, so that the count is right
  if (select count(*) from scribe.documents d where d.user_id = new.user_id) >= 500 then
    raise exception 'too many documents' using errcode = 'SCL01';
  end if;
  return new;
end $$
"""

RECORD_WORDS = r"""
create function scribe.record_words() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
declare n integer; total bigint;
begin
  if tg_op = 'DELETE' and not exists (select 1 from scribe.documents d where d.user_id = old.user_id and d.id = old.document_id) then
    return old;
  end if;
  if tg_op <> 'INSERT' then
    raise exception 'the original words are never changed' using errcode = 'insufficient_privilege';
  end if;
  perform 1 from scribe.documents d where d.user_id = new.user_id and d.id = new.document_id for no key update;
  select coalesce(max(w.seq), 0), coalesce(sum(char_length(w.text)), 0) into n, total
    from scribe.document_words w where w.user_id = new.user_id and w.document_id = new.document_id;
  if n >= 100 or total + char_length(new.text) > 200000 then
    raise exception 'too many words' using errcode = 'SCL02';
  end if;
  new.seq := n + 1;
  new.units := char_length(new.text) + char_length(regexp_replace(new.text, '[^\U00010000-\U0010FFFF]', '', 'g'));
  return new;
end $$
"""

# What only the server's checks may say (M14, as another role) is put back when scribe_app writes, besides its having no privilege
# on those columns. Changed content is no longer what was checked, and no longer what was transcribed (T0, T1); a T2, T3 or T4 and
# the maker stay, so that an AI's words do not become the student's by being touched, undone or copied.
GUARD_OBJECTS = """
create function scribe.guard_object() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
declare item jsonb; n integer; ref jsonb;
begin
  if tg_op = 'INSERT' then
    perform 1 from scribe.documents d where d.user_id = new.user_id and d.id = new.document_id for no key update;
    select count(*) into n from scribe.objects o where o.user_id = new.user_id and o.document_id = new.document_id;
    if n >= 200 then
      raise exception 'too many objects' using errcode = 'SCL03';
    end if;
    if current_user = 'scribe_app' then
      new.transform := null;
      new.actor := 'student';
      new.source := '[]';
      new.air := null;
      new.validation_state := 'not-validated';
      new.verdict := 'unchecked';
      new.checks := '[]';
      if new.from_version is not null then
        select case when v.document_id = new.document_id then new.from_object else new.id end, e into new.id, item
          from scribe.versions v, jsonb_array_elements(v.snapshot) e
          where v.user_id = new.user_id and v.id = new.from_version and e ->> 'id' = new.from_object::text;
        if not found then
          raise exception 'no such object in no such version' using errcode = 'insufficient_privilege';
        end if;
        new.kind := item ->> 'kind';
        new.title := item ->> 'title';
        new.description := item ->> 'description';
        new.payload := item -> 'payload';
        new.spoken_names := array(select jsonb_array_elements_text(item -> 'spoken_names'));
        new.position := (item ->> 'position')::integer;
        new.source := item -> 'source';
        new.transform := item ->> 'transform';
        new.actor := item ->> 'actor';
        new.air := nullif(item -> 'air', 'null');
      end if;
    end if;
  elsif current_user = 'scribe_app' then
    new.actor := old.actor;
    new.source := old.source;
    new.transform := old.transform;
    new.air := old.air;
    new.validation_state := old.validation_state;
    new.verdict := old.verdict;
    new.checks := old.checks;
    if (new.payload, new.title, new.description) is distinct from (old.payload, old.title, old.description) then
      new.validation_state := 'not-validated';
      new.verdict := 'unchecked';
      new.checks := '[]';
      new.air := null;
      if new.transform in ('T0', 'T1') then
        new.transform := null;
      end if;
    end if;
  end if;
  if current_user <> 'scribe_app' and (tg_op = 'INSERT' or new.source is distinct from old.source) and jsonb_typeof(new.source) = 'array' then
    for ref in select jsonb_array_elements(new.source) loop
      if not exists (select 1 from scribe.document_words w where w.user_id = new.user_id and w.document_id = new.document_id
          and to_jsonb(w.seq) = ref -> 'id' and jsonb_typeof(ref -> 'span' -> 0) = 'number' and jsonb_typeof(ref -> 'span' -> 1) = 'number'
          and (ref -> 'span' ->> 0)::numeric between 0 and (ref -> 'span' ->> 1)::numeric and (ref -> 'span' ->> 1)::numeric <= w.units) then
        raise exception 'a source is not a span of the original words' using errcode = 'check_violation';
      end if;
    end loop;
  end if;
  return new;
end $$
"""

# A version is what the objects are when it is made; the caller says only why. Once made it never changes. The app may delete a
# version that is out of the window (the newest 100, and of those the newest 4 MB); the trigger after an insert does so.
RECORD_VERSION = """
create function scribe.record_version() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
declare head scribe.versions;
begin
  if tg_op = 'UPDATE' then
    raise exception 'a version never changes' using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'DELETE' then
    if exists (select 1 from scribe.documents d where d.user_id = old.user_id and d.id = old.document_id)
      and not (select count(*) >= 100 or coalesce(sum(v.bytes), 0) + old.bytes > 4194304 from scribe.versions v
               where v.user_id = old.user_id and v.document_id = old.document_id and v.number > old.number) then
      raise exception 'a version is kept' using errcode = 'insufficient_privilege';
    end if;
    return old;
  end if;
  select d.title into new.title from scribe.documents d where d.user_id = new.user_id and d.id = new.document_id for no key update;
  new.title := coalesce(new.title, '');
  select v.* into head from scribe.versions v where v.user_id = new.user_id and v.document_id = new.document_id order by v.number desc limit 1;
  new.number := coalesce(head.number, 0) + 1;
  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'kind', o.kind, 'title', o.title, 'description', o.description, 'payload', o.payload,
      'spoken_names', o.spoken_names, 'position', o.position, 'source', o.source, 'transform', o.transform, 'actor', o.actor,
      'validation_state', o.validation_state, 'verdict', o.verdict, 'checks', o.checks, 'air', o.air) order by o.position), '[]'), count(*)
    into new.snapshot, new.object_count from scribe.objects o where o.user_id = new.user_id and o.document_id = new.document_id;
  new.bytes := octet_length(new.snapshot::text);
  if new.bytes > 524288 then
    raise exception 'the document is too large' using errcode = 'SCL04';
  end if;
  if new.action = 'undone' and head.undo_to is not null then
    new.state := head.undo_to;
    new.redo := head.redo || head.state;
  elsif new.action = 'redone' and cardinality(head.redo) > 0 then
    new.state := head.redo[cardinality(head.redo)];
    new.redo := head.redo[1 : cardinality(head.redo) - 1];
  else
    if new.action in ('undone', 'redone') then
      raise exception 'nothing to undo or redo' using errcode = 'insufficient_privilege';
    end if;
    new.state := new.number;
    new.redo := '{}';
    new.undo_to := head.state;
    return new;
  end if;
  new.target := new.state;
  select v.undo_to into new.undo_to from scribe.versions v
    where v.user_id = new.user_id and v.document_id = new.document_id and v.state = new.state order by v.number desc limit 1;
  return new;
end $$
"""

PRUNE_VERSIONS = """
create function scribe.prune_versions() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  delete from scribe.versions x where x.user_id = new.user_id and x.document_id = new.document_id and x.number < new.number and x.number in (
    select w.number from (select v.number, row_number() over newest as nth, sum(v.bytes) over newest as total from scribe.versions v
      where v.user_id = new.user_id and v.document_id = new.document_id window newest as (order by v.number desc)) w
    where w.nth > 100 or w.total > 4194304);
  return null;
end $$
"""

FUNCTIONS = ("document_limits", "record_words", "guard_object", "record_version", "prune_versions")
TABLES = ("idempotency_keys", "versions", "objects", "document_words", "documents")


def _touch(table: str, fixed: str) -> str:
    return f"create trigger touch_row before insert or update on scribe.{table} for each row execute function scribe.touch_row({fixed})"


def upgrade() -> None:
    for sql in (
        DOCUMENTS,
        "create index documents_created on scribe.documents (user_id, created_at, id)",
        "create index documents_updated on scribe.documents (user_id, updated_at, id)",
        WORDS,
        OBJECTS,
        VERSIONS,
        KEYS,
        LIMIT_DOCUMENTS,
        RECORD_WORDS,
        GUARD_OBJECTS,
        RECORD_VERSION,
        PRUNE_VERSIONS,
        "revoke all on function " + ", ".join(f"scribe.{f}()" for f in FUNCTIONS) + " from public",
        "create trigger limits before insert or update on scribe.documents for each row execute function scribe.document_limits()",
        "create trigger record before insert or update or delete on scribe.document_words for each row execute function scribe.record_words()",
        "create trigger guard before insert or update on scribe.objects for each row execute function scribe.guard_object()",
        "create trigger record before insert or update or delete on scribe.versions for each row execute function scribe.record_version()",
        "create trigger prune after insert on scribe.versions for each row execute function scribe.prune_versions()",
        _touch("documents", "'id', 'user_id', 'mode'"),
        _touch("document_words", "'id', 'user_id', 'document_id'"),
        _touch("objects", "'id', 'user_id', 'document_id', 'kind'"),
        _touch("versions", "'id', 'user_id', 'document_id'"),
        _touch("idempotency_keys", "'id', 'user_id'"),
        *owned_table("documents", "user_id", insert="id, user_id, title, subject, language", update="title, subject, language, status, favourite, deleted_at",
                     delete=True),
        *only_from_bin("documents", "user_id"),
        *owned_table("document_words", "user_id", insert="user_id, document_id, text, language"),
        *owned_table("objects", "user_id", insert="id, user_id, document_id, kind, title, description, payload, spoken_names, position, from_version, from_object",
                     update="title, description, payload, spoken_names, position", delete=True),
        *owned_table("versions", "user_id", insert="user_id, document_id, action, object_id, target", delete=True),
        *owned_table("idempotency_keys", "user_id", insert="user_id, key, request_hash, document_id, object_id", delete=True),
    ):
        op.execute(sql)


def downgrade() -> None:
    for t in TABLES:
        op.execute(f"drop table scribe.{t}")
    for f in FUNCTIONS:
        op.execute(f"drop function scribe.{f}()")
