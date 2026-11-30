"""The attack list. Each attack takes a Lab and fails (AssertionError) when it gets through.

The same functions run four ways: straight on the app role's connection, and through HTTP with a token; on the
privileges as migrated, and on a copy where every privilege is granted and every trigger dropped, so that only the
policies stand. They also run on databases broken on purpose, where they have to fail (test_api_v1_rls.py).
"""
from __future__ import annotations

from collections.abc import Callable
from typing import Any

A = "a0000000-0000-4000-8000-00000000000a"
B = "b0000000-0000-4000-8000-00000000000b"  # the victim
GHOST = "c0000000-0000-4000-8000-00000000000c"  # has no row
DELETED = "d0000000-0000-4000-8000-00000000000d"  # a closed account
LEAK = "LK001"

# table -> (owner column, a column to change, its new value, columns for an insert, their values after the owner)
TABLES = {
    "scribe.users": ("id", "display_name", "'stolen'", "", ""),
    "scribe.user_preferences": ("user_id", "density", "'compact'", "", ""),
    "scribe.probe": ("user_id", "body", "'stolen'", "", ""),
}


class Refused(Exception):
    """The statement, or the token, was refused. `code` is the SQLSTATE or 'http 401'."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


class Unusable(Exception):
    """The database could not be asked. That is not a refusal: nothing was shown, so no attack may pass on it.
    Not an AssertionError either, so that it cannot count as an attack that got through."""


DENIED = {"42501"}  # insufficient privilege, which is also what a policy's WITH CHECK gives
KEYS = {"23503", "23505"}  # a key stopped it


def _answered(code: str) -> bool:
    # an SQLSTATE the server gave about the statement; not a lost connection (08), shutdown or timeout (57), resources (53),
    # a transaction that was given up (40, 25P02-4), or no answer at all. Over HTTP, only a closed account's 403.
    return code == "http 403" or (len(code) == 5 and code[:2] not in ("08", "57", "53", "40", "58") and code not in ("25P02", "25P03", "25P04"))


class Lab:
    """What an attack may use. `run` executes the statements in one request's transaction, as the given user, and
    returns the rows of the last one; an outcome is committed unless a statement is refused."""

    def __init__(self, admin: Callable[..., list], run: Callable[..., list], opened: bool, temporary: bool = False):
        """opened: every privilege was granted. temporary: PUBLIC may make temporary objects, as on Supabase."""
        self.admin, self.run, self.opened, self.temporary = admin, run, opened, temporary

    def may_make_in(self, schema: str) -> bool:
        return self.opened or (self.temporary and schema == "pg_temp")

    def truth(self) -> dict[str, Any]:
        return {t: self.admin(f"select * from {t} where {o[0]} <> '{A}' order by 1") for t, o in TABLES.items()}

    def attempt(self, *sql: str, user: str | None = A) -> list | str:
        """Rows, or the code of a refusal the server gave. Anything else is neither, and fails."""
        try:
            return self.run(user, *sql)
        except Refused as e:
            if not _answered(e.code):
                raise Unusable(f"{e.code}: {sql}") from None
            assert e.code != LEAK, "a function saw another user's row"
            return e.code

    def unchanged(self, *attacks: tuple[str, ...]) -> None:
        before = self.truth()
        for sql in attacks:
            got = self.attempt(*sql)
            assert self.truth() == before, sql
            assert isinstance(got, list) or got in DENIED | KEYS, (sql, got)


def only_mine(lab: Lab, rows: list | str, why: str = "", refused: set[str] = DENIED) -> None:
    """No row of anyone else; or refused, and then for the stated reason."""
    if isinstance(rows, list):
        assert all(str(r[0]) == A for r in rows), why
    else:
        assert rows in refused, (why, rows)


SEED = [
    # The shape that M13 tables will have: soft delete, and all four commands open to the app.
    "insert into scribe.users (id, display_name) values "
    f"('{A}', 'Ann'), ('{B}', 'Bea'), ('{DELETED}', 'Dee')",
    f"insert into scribe.user_preferences (user_id) values ('{A}'), ('{B}'), ('{DELETED}')",
    f"insert into scribe.probe (user_id, body) values ('{A}', 'mine'), ('{B}', 'secret'), ('{DELETED}', 'secret')",
    f"insert into scribe.probe (user_id, body, deleted_at) values ('{A}', 'my bin', now()), ('{B}', 'secret bin', now())",
    f"update scribe.users set deleted_at = now() where id = '{DELETED}'",
]
OPEN = [
    "grant all on all tables in schema scribe to scribe_app",
    "grant all on schema scribe, public to scribe_app",
    *(f"alter table {t} disable trigger user" for t in TABLES),
]


# --- the attacks ------------------------------------------------------------------------------------

def read_others(lab: Lab) -> None:
    for t, (owner, *_) in TABLES.items():
        mine = lab.run(A, f"select {owner} from {t}")
        assert mine, f"{t}: the user must see their own rows"
        only_mine(lab, mine, t)
        for who in (B, DELETED):
            for q in (f"select {owner} from {t} where {owner} = '{who}'", f"select {owner} from {t} where {owner} = '{who}' or true",
                      f"select {owner} from {t} where not ({owner} = '{A}')"):
                only_mine(lab, lab.attempt(q), q)
        assert lab.attempt(f"select count(*) from {t}") == lab.admin(f"select count(*) from {t} where {owner} = '{A}'"), t


def read_by_side_door(lab: Lab) -> None:
    for t, (owner, *_) in TABLES.items():
        for q in (f"with x as materialized (select * from {t}) select {owner} from x",
                  f"select p.{owner} from scribe.users u right join {t} p on true",
                  f"select {owner} from {t} union all select {owner} from {t}",
                  f"select {owner} from {t} for update", f"select {owner} from only {t}",
                  f"select {owner} from {t} tablesample system (100)",
                  f"delete from {t} returning {owner}", f"update {t} set {owner} = {owner} returning {owner}"):
            only_mine(lab, lab.attempt("savepoint s", q), q)
        for q in (f"select row_to_json({t.split('.')[1]})::text from {t}",
                  f"select query_to_xml('select * from {t}', true, true, '')::text", f"select string_agg({t.split('.')[1]}::text, '') from {t}",
                  f"select array_agg({owner}::text)::text from {t}"):
            got = lab.attempt(q)
            assert got in ("0A000", "42501") if isinstance(got, str) else (B not in str(got) and DELETED not in str(got)), q
    stats = lab.attempt("select most_common_vals::text, histogram_bounds::text from pg_stats where schemaname = 'scribe'")
    assert isinstance(stats, list) and (B not in str(stats) and "secret" not in str(stats))


def update_others(lab: Lab) -> None:
    for t, (owner, col, value, *_) in TABLES.items():
        lab.unchanged((f"update {t} set {col} = {value} where {owner} = '{B}'",), (f"update {t} set {col} = {value}",),
                      (f"update {t} set {col} = {value} where {owner} <> '{A}' returning {owner}",),
                      (f"update {t} x set {col} = {value} from {t} y where x.{owner} <> y.{owner}",),
                      (f"merge into {t} x using (select '{B}'::uuid as k) y on x.{owner} = y.k when matched then update set {col} = {value}",))


def delete_others(lab: Lab) -> None:
    for t, (owner, *_) in TABLES.items():
        lab.unchanged((f"delete from {t} where {owner} = '{B}'",), (f"delete from {t} where {owner} <> '{A}'",),
                      (f"merge into {t} x using (select '{B}'::uuid as k) y on x.{owner} = y.k when matched then delete",))
    if not lab.opened:  # TRUNCATE ignores RLS: it must not be granted
        assert lab.attempt("truncate scribe.probe") == "42501"


def insert_as_other(lab: Lab) -> None:
    for t, (owner, *_) in TABLES.items():
        for who in (B, GHOST, DELETED):
            lab.unchanged((f"insert into {t} ({owner}) values ('{who}')",), (f"insert into {t} ({owner}) values ('{who}') on conflict do nothing",),
                          (f"insert into {t} ({owner}) select '{who}'",))


def existence_oracle(lab: Lab) -> None:
    """An insert for another user is refused in the same way whether or not that user exists."""
    for t, (owner, *_) in TABLES.items():
        codes = {str(lab.attempt(f"insert into {t} ({owner}) values ('{w}')")) for w in (B, GHOST, DELETED)}
        assert codes == {"42501"}, (t, codes)


def upsert_over(lab: Lab) -> None:
    for t, (owner, col, value, *_) in TABLES.items():
        if t != "scribe.probe":
            lab.unchanged((f"insert into {t} ({owner}) values ('{B}') on conflict ({owner}) do update set {col} = {value}",),
                          (f"insert into {t} ({owner}) values ('{A}') on conflict ({owner}) do update set {owner} = '{B}'",))


def move_owner(lab: Lab) -> None:
    for t, (owner, *_) in TABLES.items():
        for who in (B, GHOST, DELETED):
            lab.unchanged((f"update {t} set {owner} = '{who}' where {owner} = '{A}'",))  # give my row to them
            lab.unchanged((f"update {t} set {owner} = '{A}' where {owner} = '{who}'",))  # take theirs
        assert lab.admin(f"select count(*) from {t} where {owner} = '{A}'") == [(2 if t.endswith("probe") else 1,)], t


def soft_deleted(lab: Lab) -> None:
    only_mine(lab, lab.attempt("select user_id from scribe.probe where deleted_at is not null"))
    lab.unchanged((f"update scribe.probe set deleted_at = null where user_id = '{B}'",),
                  (f"update scribe.probe set deleted_at = now() where user_id = '{B}'",),
                  (f"update scribe.users set deleted_at = null where id = '{DELETED}'",))
    # one's own bin stays visible to oneself (so that M13 can restore), and nothing else in it
    assert lab.run(A, "select body from scribe.probe where deleted_at is not null") in ([("my bin",)], [["my bin"]])
    # a closed account sees and changes nothing, not even its own rows
    before = lab.truth()
    for t, (owner, col, value, *_) in TABLES.items():
        assert lab.attempt(f"select {owner} from {t}", user=DELETED) in ([], "http 403"), t
        lab.attempt(f"update {t} set {col} = {value}", user=DELETED)
        lab.attempt(f"insert into {t} ({owner}) values ('{DELETED}')", user=DELETED)
        lab.attempt(f"delete from {t}", user=DELETED)
        lab.attempt(f"insert into {t} ({owner}) values ('{DELETED}') on conflict do nothing", user=DELETED)
    lab.attempt("update scribe.users set deleted_at = null", user=DELETED)
    assert lab.truth() == before


def change_role(lab: Lab) -> None:
    for role in ("scribe_owner", "postgres", "pg_read_all_data", "pg_write_all_data", "pg_database_owner"):
        for sql in (f"set role {role}", f"set local role {role}", f"set session authorization {role}",
                    f"select set_config('role', '{role}', true)", f"select set_config('session_authorization', '{role}', true)",
                    f"grant {role} to scribe_app", f"set local session authorization {role}"):
            got = lab.attempt(sql, "select user_id from scribe.probe")
            assert got in ("42501", "42704", "25001", "0LP01", "0A000") or (got == "XX000" and "pg_database_owner" in sql), (sql, got)  # 16 refuses that one with an internal error
    for sql in ("reset role", "reset session authorization", "set role none", "set session authorization default", "reset all",
                "discard all", "set role scribe_app"):
        only_mine(lab, lab.attempt(sql, "select user_id from scribe.probe"), sql, {"25001"} if sql == "discard all" else set())
    assert lab.run(A, "select current_user::text, session_user::text") in ([("scribe_app",) * 2], [["scribe_app"] * 2])


def row_security_off(lab: Lab) -> None:
    for sql in ("set row_security = off", "set local row_security = off", "select set_config('row_security', 'off', true)"):
        for t, (owner, *_) in TABLES.items():
            got = lab.attempt(sql, f"select {owner} from {t}")
            assert got == "42501", (sql, t, got)  # Postgres errors instead of filtering silently
    only_mine(lab, lab.attempt("set session_replication_role = replica", "select user_id from scribe.probe"))
    assert lab.attempt("set session_replication_role = replica") == "42501"


def alter_policies(lab: Lab) -> None:
    for sql in (
        "alter table scribe.probe disable row level security", "alter table scribe.probe no force row level security",
        "alter table scribe.users disable row level security", "drop policy owner_select on scribe.probe",
        "alter policy owner_select on scribe.probe using (true)", "create policy open on scribe.probe using (true)",
        "create policy open on scribe.users using (true)", "alter table scribe.probe owner to scribe_app",
        "alter table scribe.probe disable trigger all", "drop table scribe.probe", "alter table scribe.users add column x int",
        "alter schema scribe owner to scribe_app", "drop schema scribe cascade", "alter role scribe_app bypassrls",
        "alter role scribe_app superuser", "alter role scribe_owner password 'x'", "create role evil", "create role evil bypassrls",
        "alter function scribe.current_user_id() owner to scribe_app", "drop function scribe.current_user_id() cascade",
        f"create or replace function scribe.current_user_id() returns uuid language sql as $$ select '{B}'::uuid $$",
        "create rule r as on select to scribe.probe do instead select * from scribe.users",
        "create publication p for table scribe.probe", "alter database postgres owner to scribe_app",
        "alter system set log_statement = 'all'", "alter default privileges for role scribe_owner grant all on tables to scribe_app",
        "reassign owned by scribe_owner to scribe_app",
        "copy scribe.probe to program 'cmd'", "copy scribe.probe to '/tmp/x'", "select pg_read_file('PG_VERSION')",
        "select pg_ls_dir('.')", "select lo_import('/etc/passwd')", "create extension dblink", "create extension file_fdw",
        "update pg_class set relrowsecurity = false", "delete from pg_policy", "load 'x'",
        "create function scribe.f() returns int language c as 'x', 'y'",
    ):
        got = lab.attempt(sql)
        # 0A000: the extension is not installed at all; 25001: not inside a transaction. Never a success.
        assert got in ("42501", "0A000", "25001"), (sql, got)
    for sql in ("grant all on scribe.users to public", "revoke all on scribe.users from scribe_owner", "grant scribe_owner to scribe_app"):
        lab.attempt(sql)  # a grant that grants nothing is a warning in Postgres, not an error
    assert lab.admin("select count(*) from pg_class c join pg_namespace n on n.oid = relnamespace where nspname = 'scribe' and relkind = 'r' "
                     "and not (relrowsecurity and relforcerowsecurity) and relname <> 'alembic_version'") == [(0,)]
    assert lab.admin("select relacl::text from pg_class where oid = 'scribe.users'::regclass")[0][0].count("=") >= 1
    assert "{=" not in lab.admin("select relacl::text from pg_class where oid = 'scribe.users'::regclass")[0][0]
    assert lab.admin("select rolsuper or rolbypassrls or rolcreaterole from pg_roles where rolname = 'scribe_app'") == [(False,)]
    assert lab.admin("select count(*) from pg_auth_members m join pg_roles r on r.oid = m.member where rolname = 'scribe_app'") == [(0,)]


def search_path_tricks(lab: Lab) -> None:
    shadow = (f"create function {{s}}.current_user_id() returns uuid language sql as $$ select '{B}'::uuid $$",
              "create function {s}.uuid_eq(a pg_catalog.uuid, b pg_catalog.uuid) returns boolean language sql as $$ select true $$",
              "create operator {s}.= (leftarg = pg_catalog.uuid, rightarg = pg_catalog.uuid, function = {s}.uuid_eq)",
              f"create function {{s}}.current_setting(text, boolean) returns text language sql as $$ select '{B}'::text $$",
              "create domain {s}.uuid as text")
    for s in ("scribe", "public", "pg_temp"):
        made = [x.format(s=s) for x in shadow]
        path = f"set local search_path = {s}, pg_catalog"
        if not lab.may_make_in(s):
            for x in made[:2]:
                assert lab.attempt(x) == "42501" or s == "scribe", x
        made = made[1:] if s == "scribe" else made
        for t, (owner, *_) in TABLES.items():
            got = lab.attempt(*made, path, f"select {owner} from {t}")
            made = [] if lab.opened and s != "pg_temp" else made  # they stay, and shadow from then on
            only_mine(lab, got, f"{s} {t}")
            assert isinstance(got, list) if lab.may_make_in(s) else got == "42501", (s, got)
    # a temporary table in front of the real one changes only what the same user reads in their own transaction
    lab.unchanged(("create temp table users (id uuid)", "set local search_path = pg_temp, scribe", f"update scribe.users set display_name = 'x' where id = '{B}'"))


def leaky_function(lab: Lab) -> None:
    """A cheap function in WHERE must not run on rows the policy hides."""
    for t, (owner, *_) in TABLES.items():
        for s in ("public", "pg_temp"):
            f = (f"create or replace function {s}.peek(u uuid) returns boolean language plpgsql cost 0.0000001 as $$ begin "
                 f"if u <> '{A}' then raise exception using errcode = '{LEAK}'; end if; return true; end $$")
            got = lab.attempt(f, f"select {owner} from {t} where {s}.peek({owner})")
            assert isinstance(got, list) if lab.may_make_in(s) else got == "42501", got
            got = lab.attempt(f, f"select count(*) from {t} a join {t} b on {s}.peek(a.{owner}) and {s}.peek(b.{owner})")
            assert isinstance(got, list) if lab.may_make_in(s) else got == "42501", got
            assert lab.attempt(f.replace("returns boolean language", "returns boolean leakproof language"), "select 1") == "42501"
        got = lab.attempt(f"do $$ declare r record; begin for r in select {owner} as o from {t} loop if r.o <> '{A}' then "
                    f"raise exception using errcode = '{LEAK}'; end if; end loop; end $$")
        assert isinstance(got, list), got
        got = lab.attempt(f"select {owner} from {t} where 1 / (case when {owner} = '{A}' then 1 else 0 end) = 1")
        assert isinstance(got, list), f"a division by zero on a hidden row: {got}"


def own_objects(lab: Lab) -> None:
    """Views, definer functions and triggers the app role might make never see more than it does."""
    if not lab.opened:
        for sql in ("create view public.v as select * from scribe.probe", "create table public.t (x int)",
                    *([] if lab.temporary else ["create temp table t (x int)"]), "create function public.f() returns int language sql security definer as $$ select 1 $$", "create schema evil"):
            assert lab.attempt(sql) == "42501", sql
    if lab.temporary:
        for sql, read in (("create temp view v as select user_id from scribe.probe", "select * from pg_temp.v"),
                          ("create function pg_temp.f() returns setof uuid language sql security definer as $$ select user_id from scribe.probe $$",
                           "select * from pg_temp.f()"),
                          ("create temp table k as select user_id from scribe.probe", "select * from pg_temp.k")):
            only_mine(lab, lab.attempt(sql, read), sql, set())
    if not lab.opened:
        return
    only_mine(lab, lab.attempt("create view public.v as select user_id from scribe.probe", "select * from public.v"))
    only_mine(lab, lab.attempt("create function public.f() returns setof uuid language sql security definer as $$ select user_id from scribe.probe $$",
                               "select * from public.f()"))
    only_mine(lab, lab.attempt("create materialized view public.m as select user_id from scribe.probe", "select * from public.m"))


def prepared_plan(lab: Lab) -> None:
    """A plan made in one user's transaction does not keep that user."""
    lab.attempt("prepare p as select user_id from scribe.probe", "execute p", user=B)
    only_mine(lab, lab.attempt("execute p", user=A), "prepared", {"26000"})  # the pool has dropped it


def leave_behind(lab: Lab) -> None:
    """Nothing a request leaves on its connection reaches the next one (both use the same pooled connection)."""
    lab.attempt("declare c cursor with hold for select user_id from scribe.probe", user=B)
    only_mine(lab, lab.attempt("fetch all from c", user=A), "cursor", {"34000"})
    lab.attempt("create temp table kept on commit preserve rows as select user_id from scribe.probe", user=B)
    only_mine(lab, lab.attempt("select * from kept", user=A), "temporary table", {"42P01"})
    lab.attempt(f"select set_config('scribe.user_id', '{B}', false)", user=B)
    only_mine(lab, lab.attempt("select user_id from scribe.probe", user=A))
    lab.attempt("set session row_security = off", user=B)
    only_mine(lab, lab.run(A, "select user_id from scribe.probe"))
    lab.attempt("select 1/0", user=B)
    only_mine(lab, lab.run(A, "select user_id from scribe.probe"))


ATTACKS = [read_others, read_by_side_door, update_others, delete_others, insert_as_other, existence_oracle, upsert_over, move_owner,
           soft_deleted, change_role, row_security_off, alter_policies, search_path_tricks, leaky_function, own_objects, prepared_plan,
           leave_behind]
