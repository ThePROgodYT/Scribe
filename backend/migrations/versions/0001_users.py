"""Users and preferences, with row level security.

Revision ID: 0001
"""
from alembic import op

from app.api_v1.rls import owned_table

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None

# The role the service uses must exist, and must not be able to get around what follows.
CHECK_ROLE = """
do $$
declare r pg_catalog.pg_roles;
begin
  select * into r from pg_catalog.pg_roles where rolname = 'scribe_app';
  if not found then
    raise exception 'the role scribe_app does not exist: run the bootstrap first';
  end if;
  if r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication
     or exists (select 1 from pg_catalog.pg_auth_members m where m.member = r.oid) or current_user = 'scribe_app' then
    raise exception 'the role scribe_app could get around row security';
  end if;
end $$
"""

# The user of this transaction, or null. One spelling only; anything else is nobody.
CURRENT_USER = """
create function scribe.current_user_id() returns pg_catalog.uuid language sql stable parallel safe
return case when current_setting('scribe.user_id', true) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            then current_setting('scribe.user_id', true)::pg_catalog.uuid end
"""

# Times and the version belong to the database; the columns named in the trigger never change.
TOUCH = """
create function scribe.touch_row() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
declare fixed text;
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_at := new.created_at;
    new.version := 1;
    return new;
  end if;
  foreach fixed in array tg_argv loop
    if to_jsonb(new) -> fixed is distinct from to_jsonb(old) -> fixed then
      raise exception 'immutable: % of %', fixed, tg_table_name using errcode = 'integrity_constraint_violation';
    end if;
  end loop;
  new.created_at := old.created_at;
  new.updated_at := clock_timestamp();
  new.version := old.version + 1;
  return new;
end $$
"""

USERS = """
create table scribe.users (
  id uuid constraint users_pkey primary key,
  display_name text constraint users_display_name_check check (char_length(display_name) between 1 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  deleted_at timestamptz
)
"""

LANGUAGE = "text not null default 'en' constraint user_preferences_{0}_check check ({0} in ('en', 'ta', 'hi', 'te', 'ml', 'kn'))"
PREFERENCES = f"""
create table scribe.user_preferences (
  user_id uuid constraint user_preferences_pkey primary key
    constraint user_preferences_user_id_fkey references scribe.users (id) on delete cascade,
  appearance text not null default 'light' constraint user_preferences_appearance_check check (appearance in ('light', 'dark', 'system')),
  density text not null default 'comfortable' constraint user_preferences_density_check check (density in ('comfortable', 'compact')),
  high_contrast boolean not null default false,
  reduced_motion boolean not null default false,
  larger_text boolean not null default false,
  spoken_feedback boolean not null default false,
  speech_rate numeric(3, 2) not null default 1 constraint user_preferences_speech_rate_check check (speech_rate in (0.75, 1, 1.25, 1.5)),
  input_language {LANGUAGE.format('input_language')},
  output_language {LANGUAGE.format('output_language')},
  interface_language {LANGUAGE.format('interface_language')},
  semantic_lock boolean not null default true,
  knowledge_graph_visible boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1
)
"""
PREFERENCE_COLUMNS = ("appearance, density, high_contrast, reduced_motion, larger_text, spoken_feedback, speech_rate, input_language, output_language, "
                      "interface_language, semantic_lock, knowledge_graph_visible")

# A closed account is hidden from itself, so that it is neither used nor made again.
MINE = "id = scribe.current_user_id() and deleted_at is null"


def upgrade() -> None:
    for sql in (
        CHECK_ROLE,
        "revoke all on schema scribe from public",
        "grant usage on schema scribe to scribe_app",
        "revoke all on scribe.alembic_version from public",
        "grant select on scribe.alembic_version to scribe_app",
        CURRENT_USER,
        TOUCH,
        "revoke all on function scribe.current_user_id(), scribe.touch_row() from public",
        "grant execute on function scribe.current_user_id() to scribe_app",
        USERS,
        "create trigger touch_row before insert or update on scribe.users for each row execute function scribe.touch_row('id')",
        "alter table scribe.users enable row level security",
        "alter table scribe.users force row level security",
        "revoke all on scribe.users from public",
        f"create policy owner_select on scribe.users for select to scribe_app using ({MINE})",
        f"create policy owner_insert on scribe.users for insert to scribe_app with check ({MINE})",
        f"create policy owner_update on scribe.users for update to scribe_app using ({MINE}) with check ({MINE})",
        "grant select, insert (id), update (display_name) on scribe.users to scribe_app",
        PREFERENCES,
        "create trigger touch_row before insert or update on scribe.user_preferences for each row execute function scribe.touch_row('user_id')",
        *owned_table("user_preferences", "user_id", insert="user_id", update=PREFERENCE_COLUMNS),
    ):
        op.execute(sql)


def downgrade() -> None:
    for sql in (
        "drop table scribe.user_preferences",
        "drop table scribe.users",
        "drop function scribe.touch_row()",
        "drop function scribe.current_user_id()",
        "revoke all on scribe.alembic_version from scribe_app",
        "revoke all on schema scribe from scribe_app",
    ):
        op.execute(sql)
