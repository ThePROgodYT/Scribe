"""Row level security: the SQL every user table is made with, and the catalog check that finds one made without it."""
from __future__ import annotations

import re

APP = "scribe_app"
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


_TABLES = """
select c.oid::bigint, n.nspname::text, c.relname::text, c.relkind::text, c.relrowsecurity, c.relforcerowsecurity,
       pg_get_userbyid(c.relowner)::text, coalesce(c.reloptions::text, ''),
       has_any_column_privilege('scribe_app', c.oid, 'SELECT'),
       has_any_column_privilege('scribe_app', c.oid, 'INSERT'),
       has_any_column_privilege('scribe_app', c.oid, 'UPDATE'),
       has_table_privilege('scribe_app', c.oid, 'DELETE'),
       has_table_privilege('scribe_app', c.oid, 'TRUNCATE'),
       has_any_column_privilege('scribe_app', c.oid, 'REFERENCES'),
       has_table_privilege('scribe_app', c.oid, 'TRIGGER'),
       has_schema_privilege('scribe_app', n.oid, 'USAGE')
         or exists (select 1 from pg_catalog.pg_roles r where r.rolname = 'scribe_app' and (
              exists (select 1 from aclexplode(c.relacl) g where g.grantee = r.oid)
              or exists (select 1 from pg_catalog.pg_attribute a, aclexplode(a.attacl) g where a.attrelid = c.oid and g.grantee = r.oid)))
from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('r', 'p', 'v', 'm', 'f') and n.nspname not in ('pg_catalog', 'information_schema') and not starts_with(n.nspname::text, 'pg_')
order by 2, 3"""
_POLICIES = """
select polrelid::bigint, polname::text, polcmd::text, polpermissive, pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid)
from pg_catalog.pg_policy
where 0::oid = any(polroles) or exists (select 1 from pg_catalog.pg_roles r where r.oid = any(polroles) and r.rolname = 'scribe_app')"""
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
where g.grantee <> owner and g.grantee <> coalesce((select oid from pg_catalog.pg_roles where rolname = 'scribe_app'), 0) order by 1, 2"""
_LETTERS = {"r": "SELECT", "a": "INSERT", "w": "UPDATE", "d": "DELETE"}  # pg_policy.polcmd; * is every command


def gaps(conn) -> list[str]:
    """What is wrong with the protection of the tables. `conn` is a psycopg connection of any role. Empty is good.

    This reads the catalog: it sees that a policy names the current user, not that its condition is right. The
    attack tests show that.
    """
    out: list[str] = []
    policies = conn.execute(_POLICIES).fetchall()
    for oid, schema, name, kind, on, forced, owner, options, *can, reachable in conn.execute(_TABLES).fetchall():
        where = f"{schema}.{name}"
        if schema != SCHEMA:
            # a grant to PUBLIC in a schema the app cannot use opens nothing (Supabase's extensions.pg_stat_statements); one to the app is reported anyway
            if any(can) and reachable:
                out.append(f"{where}: {APP} can use a table outside the schema")
            continue
        if kind in "mf":
            out.append(f"{where}: a {'materialized view' if kind == 'm' else 'foreign table'} cannot have row security")
            continue
        if kind == "v":
            if any(can) and not re.search(r"security_invoker=(true|on|1|yes)\b", options):
                out.append(f"{where}: a view without security_invoker")
            continue
        if owner == APP:
            out.append(f"{where}: owned by {APP}")
        for p, word in zip(can[4:], ("TRUNCATE", "REFERENCES", "TRIGGER"), strict=True):
            if p:
                out.append(f"{where}: {APP} has {word}, which row security does not cover")
        if name in NOT_USER_TABLES:
            if any(can[1:]):
                out.append(f"{where}: {APP} can write it")
            continue
        if not on:
            out.append(f"{where}: row security is not enabled")
        if not forced:
            out.append(f"{where}: row security is not forced")
        mine = [p[1:] for p in policies if p[0] == oid]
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
        if name != "users" and not any(p[0] == "active_account" and p[1] == "*" and not p[2] for p in mine):
            out.append(f"{where}: no active_account policy")
    out += [f"{what}: {who} was granted something" for what, who in conn.execute(_OTHERS).fetchall()]
    out += [f"{f}: SECURITY DEFINER" for (f,) in conn.execute(_DEFINERS).fetchall()]
    return out
