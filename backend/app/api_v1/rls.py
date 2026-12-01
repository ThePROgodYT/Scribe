"""Row level security: the SQL every user table is made with, and the catalog check that finds one made without it."""
from __future__ import annotations

import re

APP, COMPILER, ERASER, EXAM = "scribe_app", "scribe_compiler", "scribe_eraser", "scribe_exam"
SCHEMA = "scribe"
NOT_USER_TABLES = {"alembic_version"}
_NAME = re.compile(r"[a-z_][a-z0-9_]{0,50}")


def _name(x: str) -> str:
    if not _NAME.fullmatch(x):
        raise ValueError("not a plain name")
    return x


def _columns(x: str) -> str:
    return ", ".join(_name(c.strip()) for c in x.split(","))


def owned_table(table: str, owner: str, *, select: bool = True, insert: str = "", update: str = "", delete: bool = False) -> list[str]:
    """RLS for a table whose rows belong to the user in `owner`. `insert` and `update` list the columns the app may
    write: leave the owner, id, version and times out of `update`. Rows in the bin (deleted_at) stay visible to their
    owner; queries leave them out. A restrictive policy shuts out closed accounts. Migrations use this: never change
    what it makes, add another function."""
    t, o = f"{SCHEMA}.{_name(table)}", _name(owner)
    mine = f"{o} = {SCHEMA}.current_user_id()"
    active = f"{mine} and exists (select 1 from {SCHEMA}.users account where account.id = {SCHEMA}.current_user_id())"
    out = [f"alter table {t} enable row level security", f"alter table {t} force row level security", f"revoke all on {t} from public",
           f"create policy active_account on {t} as restrictive for all to {APP} using ({active}) with check ({active})"]
    if select:
        out += [f"create policy owner_select on {t} for select to {APP} using ({mine})", f"grant select on {t} to {APP}"]
    if insert:
        out += [f"create policy owner_insert on {t} for insert to {APP} with check ({mine})", f"grant insert ({_columns(insert)}) on {t} to {APP}"]
    if update:
        out += [f"create policy owner_update on {t} for update to {APP} using ({mine}) with check ({mine})",
                f"grant update ({_columns(update)}) on {t} to {APP}"]
    if delete:
        out += [f"create policy owner_delete on {t} for delete to {APP} using ({mine})", f"grant delete on {t} to {APP}"]
    return out


def only_from_bin(table: str, owner: str) -> list[str]:
    """Besides owned_table, with delete=True: a row is deleted for good only when it is in the bin (deleted_at). Migrations use this: never
    change what it makes."""
    return [f"create policy only_from_bin on {SCHEMA}.{_name(table)} as restrictive for delete to {APP} "
            f"using ({_name(owner)} = {SCHEMA}.current_user_id() and deleted_at is not null)"]


def compiler_table(table: str, owner: str, *, insert: str = "", update: str = "", delete: bool = False) -> list[str]:
    """What scribe_compiler may do with a table that owned_table made: the same two locks, its own policies and column grants. Migrations use
    this: never change what it makes."""
    t, o = f"{SCHEMA}.{_name(table)}", _name(owner)
    mine = f"{o} = {SCHEMA}.current_user_id()"
    active = f"{mine} and exists (select 1 from {SCHEMA}.users account where account.id = {SCHEMA}.current_user_id())"
    out = [f"create policy compiler_active on {t} as restrictive for all to {COMPILER} using ({active}) with check ({active})",
           f"create policy compiler_select on {t} for select to {COMPILER} using ({mine})", f"grant select on {t} to {COMPILER}"]
    if insert:
        out += [f"create policy compiler_insert on {t} for insert to {COMPILER} with check ({mine})", f"grant insert ({_columns(insert)}) on {t} to {COMPILER}"]
    if update:
        out += [f"create policy compiler_update on {t} for update to {COMPILER} using ({mine}) with check ({mine})",
                f"grant update ({_columns(update)}) on {t} to {COMPILER}"]
    if delete:
        out += [f"create policy compiler_delete on {t} for delete to {COMPILER} using ({mine})", f"grant delete on {t} to {COMPILER}"]
    return out


def eraser_table(table: str, owner: str) -> list[str]:
    """What scribe_eraser may do with a table that owned_table made: delete the rows of the user whose account is closed, and see whose they
    are. Migrations use this: never change what it makes."""
    t, o = f"{SCHEMA}.{_name(table)}", _name(owner)
    mine = f"{o} = {SCHEMA}.current_user_id()"
    closed = f"{mine} and exists (select 1 from {SCHEMA}.users account where account.id = {SCHEMA}.current_user_id() and account.deleted_at is not null)"
    return [f"create policy eraser_closed on {t} as restrictive for all to {ERASER} using ({closed}) with check ({closed})",
            f"create policy eraser_select on {t} for select to {ERASER} using ({mine})", f"grant select ({o}) on {t} to {ERASER}",
            f"create policy eraser_delete on {t} for delete to {ERASER} using ({mine})", f"grant delete on {t} to {ERASER}"]


def shut_in_exam(table: str, *roles: str) -> list[str]:
    """Besides owned_table: nothing of it is seen or written by the roles that serve requests from it while the user sits an exam. The trigger is for
    a write that began before the sitting did. Migrations use this: never change what it makes."""
    t = f"{SCHEMA}.{_name(table)}"
    free = f"{SCHEMA}.current_user_id() is not null and (select {SCHEMA}.current_exam()) is null"
    return [f"create policy not_in_exam on {t} as restrictive for all to {', '.join(_name(r) for r in (APP, *roles))} using ({free}) with check ({free})",
            f"create trigger a_not_in_exam before insert or update or delete on {t} for each statement execute function {SCHEMA}.shut_in_exam()"]


def exam_table(table: str, seen: str, *, insert: str = "", update: str = "", delete: str = "", own: str = "", adds: str = "", elsewhere: str = "true") -> list[str]:
    """A table of the exams, for scribe_exam alone: `seen` says which rows are the current user's to see, `own` (or `seen`) which they may write and
    `adds` (or `own`) which they may add, `elsewhere` what is left of it while they sit an exam. The second lock is for closed accounts. scribe_app gets a lock and no policy.
    Migrations use this: never change what it makes."""
    t, own = f"{SCHEMA}.{_name(table)}", own or seen
    active = f"({seen}) and ({elsewhere}) and exists (select 1 from {SCHEMA}.users account where account.id = {SCHEMA}.current_user_id())"
    out = [f"alter table {t} enable row level security", f"alter table {t} force row level security", f"revoke all on {t} from public",
           f"create policy active_account on {t} as restrictive for all to {APP} using ({SCHEMA}.current_user_id() is null and false) with check ({SCHEMA}.current_user_id() is null and false)",
           f"create policy exam_active on {t} as restrictive for all to {EXAM} using ({active}) with check ({active})",
           f"create policy exam_select on {t} for select to {EXAM} using ({seen})", f"grant select on {t} to {EXAM}"]
    if insert:
        out += [f"create policy exam_insert on {t} for insert to {EXAM} with check ({adds or own})", f"grant insert ({_columns(insert)}) on {t} to {EXAM}"]
    if update:
        out += [f"create policy exam_update on {t} for update to {EXAM} using ({own}) with check ({own})", f"grant update ({_columns(update)}) on {t} to {EXAM}"]
    if delete:
        out += [f"create policy exam_delete on {t} for delete to {EXAM} using ({delete})", f"grant delete on {t} to {EXAM}"]
    return out


# What scribe_app must not write: the compiler's, and what the database works out itself. rls.gaps reports it when the app can.
SERVER_COLUMNS = {"objects": ("validation_state", "verdict", "checks", "transform", "actor", "source", "air"), "versions": ("words_used",),
                  "compilations": ("state", "words", "engine", "result"), "readings": ("candidates", "shown", "texts", "status"),
                  "defence_sessions": ("questions", "left_out", "engine"), "defence_answers": ("question", "text", "feedback", "engine"),
                  "graph_evidence": ("kind", "title", "words", "verdict")}

_TABLES = """
select c.oid::bigint, n.nspname::text, c.relname::text, c.relkind::text, c.relrowsecurity, c.relforcerowsecurity,
       pg_get_userbyid(c.relowner)::text, coalesce(c.reloptions::text, ''),
       has_any_column_privilege(%(role)s, c.oid, 'SELECT'),
       has_any_column_privilege(%(role)s, c.oid, 'INSERT'),
       has_any_column_privilege(%(role)s, c.oid, 'UPDATE'),
       has_table_privilege(%(role)s, c.oid, 'DELETE'),
       has_table_privilege(%(role)s, c.oid, 'TRUNCATE'),
       has_any_column_privilege(%(role)s, c.oid, 'REFERENCES'),
       has_table_privilege(%(role)s, c.oid, 'TRIGGER'),
       has_schema_privilege(%(role)s, n.oid, 'USAGE')
         or exists (select 1 from pg_catalog.pg_roles r where r.rolname = %(role)s and (
              exists (select 1 from aclexplode(c.relacl) g where g.grantee = r.oid)
              or exists (select 1 from pg_catalog.pg_attribute a, aclexplode(a.attacl) g where a.attrelid = c.oid and g.grantee = r.oid)))
from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('r', 'p', 'v', 'm', 'f') and n.nspname not in ('pg_catalog', 'information_schema') and not starts_with(n.nspname::text, 'pg_')
order by 2, 3"""
_POLICIES = """
select polrelid::bigint, polname::text, polcmd::text, polpermissive, pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid)
from pg_catalog.pg_policy
where 0::oid = any(polroles) or exists (select 1 from pg_catalog.pg_roles r where r.oid = any(polroles) and r.rolname = %(role)s)"""
_DEFINERS = """
select p.oid::regprocedure::text from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'scribe' and p.prosecdef"""
# Who else was granted anything in the schema. Row security would not stop all of them: Supabase's service_role has BYPASSRLS.
_OTHERS = """
with mine as (
  select 'schema scribe' as what, nspowner as owner, coalesce(nspacl, acldefault('n', nspowner)) as acl from pg_catalog.pg_namespace where nspname = 'scribe'
  union all select 'scribe.' || c.relname, c.relowner, coalesce(c.relacl, acldefault(case c.relkind when 'S' then 's' else 'r' end::"char", c.relowner))
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace where n.nspname = 'scribe' and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
  union all select 'scribe.' || c.relname, c.relowner, a.attacl from pg_catalog.pg_attribute a join pg_catalog.pg_class c on c.oid = a.attrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace where n.nspname = 'scribe' and a.attacl is not null and not a.attisdropped
  union all select 'function scribe.' || p.proname, p.proowner, coalesce(p.proacl, acldefault('f', p.proowner))
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace where n.nspname = 'scribe'
)
select distinct what::text, case g.grantee when 0 then 'PUBLIC' else pg_get_userbyid(g.grantee) end::text
from mine, aclexplode(acl) g
where g.grantee <> owner and g.grantee not in (select oid from pg_catalog.pg_roles where rolname in ('scribe_app', 'scribe_compiler', 'scribe_eraser', 'scribe_exam')) order by 1, 2"""
_WRITABLE = """
select c.relname::text, a.attname::text from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
where n.nspname = 'scribe' and c.relkind in ('r', 'p')
  and (has_column_privilege('scribe_app', c.oid, a.attnum, 'INSERT') or has_column_privilege('scribe_app', c.oid, a.attnum, 'UPDATE'))"""
_MEMBERS = """
select u.rolname::text from pg_catalog.pg_auth_members m join pg_catalog.pg_roles r on r.oid = m.roleid join pg_catalog.pg_roles u on u.oid = m.member
where r.rolname = %(role)s and u.rolname in ('scribe_app', 'scribe_owner', 'scribe_compiler', 'scribe_eraser', 'scribe_exam') order by 1"""
_LETTERS = {"r": "SELECT", "a": "INSERT", "w": "UPDATE", "d": "DELETE"}  # pg_policy.polcmd; * is every command


def gaps(conn) -> list[str]:
    """What is wrong with the protection of the tables. `conn` is a psycopg connection of any role. Empty is good.

    This reads the catalog: it sees that a policy names the current user, not that its condition is right. The
    attack tests show that.
    """
    out = _of_role(conn, APP, "active_account")
    if conn.execute("select 1 from pg_catalog.pg_roles where rolname = %s", (COMPILER,)).fetchone():  # made after migration 0002
        out += [g for g in _of_role(conn, COMPILER, "compiler_active") if g not in out]
        out += [f"{SCHEMA}.{t}: {APP} can write {c}, which is the compiler's or the database's" for t, c in conn.execute(_WRITABLE).fetchall() if c in SERVER_COLUMNS.get(t, ())]
        out += [f"{who} can act as {COMPILER}" for (who,) in conn.execute(_MEMBERS, {"role": COMPILER}).fetchall()]
    if conn.execute("select 1 from pg_catalog.pg_roles where rolname = %s", (ERASER,)).fetchone():  # made after migration 0003
        out += [g for g in _of_role(conn, ERASER, "eraser_closed") if g not in out]
        out += [f"{who} can act as {ERASER}" for (who,) in conn.execute(_MEMBERS, {"role": ERASER}).fetchall()]
    if conn.execute("select 1 from pg_catalog.pg_roles where rolname = %s", (EXAM,)).fetchone():  # made after migration 0004
        out += [g for g in _of_role(conn, EXAM, "exam_active") if g not in out]
        out += [f"{who} can act as {EXAM}" for (who,) in conn.execute(_MEMBERS, {"role": EXAM}).fetchall()]
    out += [f"{what}: {who} was granted something" for what, who in conn.execute(_OTHERS).fetchall()]
    out += [f"{f}: SECURITY DEFINER" for (f,) in conn.execute(_DEFINERS).fetchall()]
    return out


def _of_role(conn, role: str, second_lock: str) -> list[str]:
    out: list[str] = []
    policies = conn.execute(_POLICIES, {"role": role}).fetchall()
    for oid, schema, name, kind, on, forced, owner, options, *can, reachable in conn.execute(_TABLES, {"role": role}).fetchall():
        where = f"{schema}.{name}"
        if schema != SCHEMA:
            # a grant to PUBLIC in a schema the role cannot use opens nothing (Supabase's extensions.pg_stat_statements); one to the role is reported anyway
            if any(can) and reachable:
                out.append(f"{where}: {role} can use a table outside the schema")
            continue
        if kind in "mf":
            out.append(f"{where}: a {'materialized view' if kind == 'm' else 'foreign table'} cannot have row security")
            continue
        if kind == "v":
            if any(can) and not re.search(r"security_invoker=(true|on|1|yes)\b", options):
                out.append(f"{where}: a view without security_invoker")
            continue
        if owner == role:
            out.append(f"{where}: owned by {role}")
        for p, word in zip(can[4:], ("TRUNCATE", "REFERENCES", "TRIGGER"), strict=True):
            if p:
                out.append(f"{where}: {role} has {word}, which row security does not cover")
        if name in NOT_USER_TABLES:
            if any(can[1:]):
                out.append(f"{where}: {role} can write it")
            continue
        if not on:
            out.append(f"{where}: row security is not enabled")
        if not forced:
            out.append(f"{where}: row security is not forced")
        mine = [p[1:] for p in policies if p[0] == oid]
        if role != APP and not any(can) and not mine:
            continue  # not its table
        if not mine:
            out.append(f"{where}: no policy")
        for pname, cmd, _, qual, check in mine:
            if cmd in "rwd*" and qual is None:
                out.append(f"{where}: policy {pname} has no USING")
            if cmd in "aw*" and check is None:
                out.append(f"{where}: policy {pname} has no WITH CHECK")
            if any(e is not None and "current_user_id()" not in e for e in (qual, check)):
                out.append(f"{where}: policy {pname} does not name the user")
        for granted, letter in zip(can[:4], _LETTERS, strict=True):
            if granted and not any(permissive and cmd in (letter, "*") for _, cmd, permissive, _, _ in mine):
                out.append(f"{where}: no policy for {_LETTERS[letter]}")
        if name != "users" and not any(p[0] == second_lock and p[1] == "*" and not p[2] for p in mine):
            out.append(f"{where}: no {second_lock} policy")
    return out
