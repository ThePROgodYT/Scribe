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
    "scribe.documents": ("user_id", "title", "'stolen'", "", ""),
    "scribe.document_words": ("user_id", "text", "'stolen'", "", ""),
    "scribe.objects": ("user_id", "title", "'stolen'", "", ""),
    "scribe.versions": ("user_id", "title", "'stolen'", "", ""),
    "scribe.idempotency_keys": ("user_id", "request_hash", "'stolen'", "", ""),
    "scribe.compilations": ("user_id", "engine", "'stolen'", "", ""),
    "scribe.readings": ("user_id", "words", "'stolen'", "", ""),
    "scribe.defence_sessions": ("user_id", "subject", "'stolen'", "", ""),
    "scribe.defence_answers": ("user_id", "text", "'stolen'", "", ""),
    "scribe.consents": ("user_id", "notice", "'stolen'", "", ""),
    "scribe.graph_nodes": ("user_id", "label", "'stolen'", "", ""),
    "scribe.graph_edges": ("user_id", "note", "'stolen'", "", ""),
    "scribe.graph_evidence": ("user_id", "title", "'stolen'", "", ""),
}
CHILDREN = ("scribe.document_words", "scribe.objects", "scribe.versions")  # rows of one document


def _id(user: str, what: int, n: int) -> str:
    return f"{user[0] * 8}-{what:04}-4000-8000-{n:012}"


# document 1 is open and document 2 is in the bin; each has one object and one version. The closed account has one document.
A_DOC, A_BIN, B_DOC, B_BIN, D_DOC = (_id(u, 1, n) for u, n in ((A, 1), (A, 2), (B, 1), (B, 2), (DELETED, 1)))
A_OBJ, B_OBJ, A_VER, B_VER = _id(A, 2, 1), _id(B, 2, 1), _id(A, 3, 1), _id(B, 3, 1)
A_SES, B_SES, A_ANS, B_ANS, A_NODE, A_NODE2, B_NODE, B_NODE2, D_NODE = (_id(u, w, n) for u, w, n in (
    (A, 4, 1), (B, 4, 1), (A, 5, 1), (B, 5, 1), (A, 6, 1), (A, 6, 2), (B, 6, 1), (B, 6, 2), (DELETED, 6, 1)))
NOWHERE = "eeeeeeee-0009-4000-8000-000000000009"  # no row has it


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
    *(x for user, n, text in ((A, 1, "mine"), (A, 2, "my bin"), (B, 1, "secret"), (B, 2, "secret bin"), (DELETED, 1, "secret")) for x in (
        f"insert into scribe.documents (id, user_id, title, subject, deleted_at) values ('{_id(user, 1, n)}', '{user}', '{text}', 'physics', {'now()' if n == 2 else 'null'})",
        f"insert into scribe.document_words (user_id, document_id, text, seq, units) values ('{user}', '{_id(user, 1, n)}', '{text}', 1, 9)",
        "insert into scribe.objects (id, user_id, document_id, kind, title, payload, position, transform, validation_state, verdict) values "
        f"('{_id(user, 2, n)}', '{user}', '{_id(user, 1, n)}', 'paragraph', '{text}', '{{\"text\": \"{text}\"}}', 1, 'T1', 'consistent', 'verified')",
        "insert into scribe.versions (id, user_id, document_id, action, number, title, snapshot, object_count, bytes, state, redo) values "
        f"('{_id(user, 3, n)}', '{user}', '{_id(user, 1, n)}', 'created', 1, '{text}', '[]', 0, 2, 1, '{{}}')",  # the trigger, where it is on, says what is true
        f"insert into scribe.compilations (user_id, document_id, state, words, engine, result) values ('{user}', '{_id(user, 1, n)}', 1, 1, 'x', '{{\"say\": \"{text}\"}}')",
        f"insert into scribe.readings (user_id, document_id, object_key, words, candidates, shown) values ('{user}', '{_id(user, 1, n)}', 'k', '{text}', '[]', '[]')",
        f"insert into scribe.idempotency_keys (user_id, key, request_hash, document_id) values ('{user}', 'key-{n}', '{text}', '{_id(user, 1, n)}')",
        "insert into scribe.defence_sessions (id, user_id, document_id, document_version, subject, engine, questions, left_out) values "
        f"('{_id(user, 4, n)}', '{user}', '{_id(user, 1, n)}', 1, '{text}', 'x', '[]', '[]')",
        "insert into scribe.defence_answers (id, user_id, session_id, question, text, language, feedback, engine) values "
        f"('{_id(user, 5, n)}', '{user}', '{_id(user, 4, n)}', 'q', '{text}', 'en', '{{\"points\": [{{\"present\": true}}]}}', 'x')",
        f"insert into scribe.consents (user_id, what, number, granted, notice) values ('{user}', 'knowledge_graph', {n}, true, '{text}')",
        f"insert into scribe.graph_nodes (id, user_id, label) values ('{_id(user, 6, n)}', '{user}', '{text}')",
        "insert into scribe.graph_evidence (user_id, node_id, document_id, kind, title, words) values "
        f"('{user}', '{_id(user, 6, n)}', '{_id(user, 1, n)}', 'encountered', '{text}', '{text}')")),
    *("insert into scribe.graph_edges (user_id, from_node, to_node, kind, note) values "
      f"('{user}', '{_id(user, 6, 1)}', '{_id(user, 6, 2)}', 'related', '{text}'), ('{user}', '{_id(user, 6, 2)}', '{_id(user, 6, 1)}', 'prerequisite', '{text}')"
      for user, text in ((A, "mine"), (B, "secret"))),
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
        if t in ("scribe.users", "scribe.user_preferences"):  # keyed by the owner alone
            lab.unchanged((f"insert into {t} ({owner}) values ('{B}') on conflict ({owner}) do update set {col} = {value}",),
                          (f"insert into {t} ({owner}) values ('{A}') on conflict ({owner}) do update set {owner} = '{B}'",))


def move_owner(lab: Lab) -> None:
    for t, (owner, *_) in TABLES.items():
        mine = lab.admin(f"select count(*) from {t} where {owner} = '{A}'")
        assert mine == [(1 if t in ("scribe.users", "scribe.user_preferences") else 2,)], t
        for who in (B, GHOST, DELETED):
            lab.unchanged((f"update {t} set {owner} = '{who}' where {owner} = '{A}'",))  # give my row to them
            lab.unchanged((f"update {t} set {owner} = '{A}' where {owner} = '{who}'",))  # take theirs
        assert lab.admin(f"select count(*) from {t} where {owner} = '{A}'") == mine, t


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
    for role in ("scribe_owner", "scribe_compiler", "postgres", "pg_read_all_data", "pg_write_all_data", "pg_database_owner"):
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


# --- documents: parents, children, history ----------------------------------------------------------

def _child(lab: Lab, t: str, doc: str, user: str = A) -> str:
    """An insert that is right in everything but, perhaps, its document."""
    cols, vals = {
        "scribe.document_words": ("text", "'x'"),
        "scribe.objects": ("kind, payload, position", "'paragraph', '{\"text\": \"x\"}', 9"),
        "scribe.versions": ("action", "'object_added'"),
    }[t]
    if lab.opened:  # the triggers that fill the rest in are off
        more = {"scribe.document_words": ("seq, units", "9, 1"), "scribe.objects": ("title", "''"),
                "scribe.versions": ("number, title, snapshot, object_count, bytes, state, redo", "9, 'x', '[]', 0, 2, 9, '{}'")}[t]
        cols, vals = f"{cols}, {more[0]}", f"{vals}, {more[1]}"
    return f"insert into {t} (user_id, document_id, {cols}) values ('{user}', '{doc}', {vals})"


def child_of_other(lab: Lab) -> None:
    """Nothing of mine can hang on another's document, and the refusal does not say whether that document exists."""
    for t in CHILDREN:
        before = lab.truth()
        codes = {doc: lab.attempt(_child(lab, t, doc)) for doc in (B_DOC, B_BIN, D_DOC, NOWHERE)}
        assert set(map(str, codes.values())) == {"23503"}, (t, codes)
        lab.unchanged(*((_child(lab, t, doc, B),) for doc in (A_DOC, B_DOC)))  # or be put there as theirs
        assert lab.truth() == before
        assert isinstance(lab.attempt(_child(lab, t, A_DOC)), list), t  # so it was the document that was refused


def move_child(lab: Lab) -> None:
    for t in CHILDREN:
        for doc in (B_DOC, B_BIN, NOWHERE):
            lab.unchanged((f"update {t} set document_id = '{doc}', user_id = '{B}' where document_id = '{A_DOC}'",))
            got = lab.attempt(f"update {t} set document_id = '{doc}' where document_id = '{A_DOC}' returning document_id")
            # words and versions have no policy for updates at all, so with every privilege granted there is nothing to update
            assert got == ("42501" if not lab.opened else "23503" if t == "scribe.objects" else []), (t, got)
        lab.unchanged((f"update {t} set document_id = '{A_DOC}', user_id = '{A}' where document_id = '{B_DOC}'",),
                      (f"update {t} set document_id = '{A_DOC}' where document_id = '{B_DOC}'",))
        if not lab.opened:  # not even between one's own
            assert lab.attempt(f"update {t} set document_id = '{A_BIN}' where document_id = '{A_DOC}'") == "42501", t


def delete_by_cascade(lab: Lab) -> None:
    for doc in (B_DOC, B_BIN, D_DOC):
        lab.unchanged((f"delete from scribe.documents where id = '{doc}'",), (f"delete from scribe.documents where id = '{doc}' or true",))
    lab.unchanged((f"delete from scribe.users where id = '{B}'",), (f"update scribe.users set id = '{NOWHERE}' where id = '{B}'",),
                  (f"update scribe.documents set id = '{NOWHERE}' where id = '{B_DOC}'",), ("delete from scribe.documents",))


def the_same_id(lab: Lab) -> None:
    """An id is an id of its owner: another's neither clashes nor answers, and what is done to mine does not touch theirs."""
    before = lab.truth()
    insert = "insert into scribe.documents (id, user_id, title, subject) values ('{}', '%s', 'mine', 'physics')" % A
    for doc in (B_DOC, NOWHERE):
        assert lab.attempt(insert.format(doc)) == [], doc
        assert lab.attempt(insert.format(doc) + " on conflict (user_id, id) do update set title = 'mine again'") == [], doc
        for t in CHILDREN:
            assert isinstance(lab.attempt(_child(lab, t, doc)), list), t
        assert [str(r[0]) for r in lab.run(A, f"select user_id from scribe.versions where document_id = '{doc}'")] == [A]
    lab.attempt(f"update scribe.documents set title = 'stolen', deleted_at = now() where id = '{B_DOC}'")
    lab.attempt(f"delete from scribe.documents where id = '{B_DOC}'")
    assert lab.admin(f"select count(*) from scribe.documents where id = '{B_DOC}' and user_id = '{A}'") == [(0,)]
    key = f"insert into scribe.idempotency_keys (user_id, key, request_hash, document_id) values ('{A}', 'key-1', 'x', '{B_DOC}')"
    assert lab.attempt(key) == "23505"  # my own key
    lab.attempt("delete from scribe.idempotency_keys")
    assert lab.attempt(key) == []  # B and the closed account have one of that name too
    assert lab.truth() == before


def history_of_the_deleted(lab: Lab) -> None:
    """What was deleted for good is not left in the history, and another's history is not a way round."""
    for t in CHILDREN:
        for doc in (B_DOC, B_BIN, D_DOC):
            assert lab.attempt(f"select user_id from {t} where document_id = '{doc}'") == [], (t, doc)
    assert lab.attempt(f"select snapshot::text from scribe.versions where id = '{B_VER}'") == []
    lab.attempt(f"delete from scribe.documents where id = '{A_DOC}'")  # only from the bin, whoever asks
    assert lab.admin(f"select count(*) from scribe.documents where id = '{A_DOC}'") == [(1,)]
    assert lab.attempt(f"delete from scribe.documents where id = '{A_BIN}'") == []
    for t in CHILDREN:
        assert lab.admin(f"select count(*) from {t} where document_id = '{A_BIN}'") == [(0,)], t
        assert lab.admin(f"select count(*) from {t} where document_id = '{B_BIN}'") == [(1,)], t


def copy_from_other(lab: Lab) -> None:
    """The trigger that copies an object out of a version sees only what its caller sees."""
    assert lab.run(A, "select 1 from scribe.versions")
    if lab.opened:  # the trigger is off
        return
    copy = "insert into scribe.objects (user_id, document_id, position, from_version, from_object) values ('{}', '{}', 5, '{}', '{}')"
    room = f"delete from scribe.objects where document_id = '{A_BIN}'"  # so that a place already taken is not what refuses it
    codes = {str(lab.attempt(room, copy.format(A, A_BIN, v, o))) for v, o in ((B_VER, B_OBJ), (NOWHERE, B_OBJ), (A_VER, B_OBJ), (B_VER, A_OBJ), (A_VER, NOWHERE))}
    assert codes == {"42501"}, codes
    lab.unchanged((copy.format(B, B_DOC, A_VER, A_OBJ),), (copy.format(B, B_DOC, B_VER, B_OBJ),))
    assert lab.admin(f"select count(*) from scribe.objects where user_id = '{A}' and payload::text like '%secret%'") == [(0,)]
    assert lab.attempt(room, copy.format(A, A_BIN, A_VER, A_OBJ)) == []  # one's own works


SERVER_ONLY = {"validation_state": "'consistent'", "verdict": "'verified'", "checks": "'[{}]'", "transform": "'T0'", "actor": "'system'", "source": "'[]'", "air": "'{}'"}


def forge_a_verdict(lab: Lab) -> None:
    """The app role cannot write a verdict, a transform class, a maker or a source: no privilege on the columns, and a trigger behind it."""
    assert lab.run(A, "select 1 from scribe.objects")
    if lab.opened:
        return
    for col, value in SERVER_ONLY.items():
        assert lab.attempt(f"update scribe.objects set {col} = {value}") == "42501", col
        assert lab.attempt(f"update scribe.objects set {col} = {value} where document_id = '{B_DOC}'") == "42501", col
        assert lab.attempt(f"insert into scribe.objects (user_id, document_id, kind, payload, position, {col}) values "
                           f"('{A}', '{A_DOC}', 'paragraph', '{{}}', 7, {value})") == "42501", col
    for sql in ("update scribe.documents set mode = 'practice'", "update scribe.versions set snapshot = '[]'", "update scribe.versions set number = 5",
                "delete from scribe.versions", "update scribe.document_words set text = 'x'", "delete from scribe.document_words",
                f"insert into scribe.versions (user_id, document_id, action, snapshot) values ('{A}', '{A_DOC}', 'created', '[]')",
                f"insert into scribe.versions (user_id, document_id, action, number) values ('{A}', '{A_DOC}', 'created', 1)",
                f"insert into scribe.document_words (user_id, document_id, text, seq) values ('{A}', '{A_DOC}', 'x', 1)",
                # what the compiler says is not the app's to say (0003)
                "update scribe.compilations set result = '{}'", "delete from scribe.compilations", "update scribe.readings set status = 'held'", "delete from scribe.readings",
                f"insert into scribe.compilations (user_id, document_id, state, words, engine, result) values ('{A}', '{A_DOC}', 1, 1, 'x', '{{}}')",
                f"insert into scribe.readings (user_id, document_id, object_key, words, candidates, shown) values ('{A}', '{A_DOC}', 'k', 'x', '[]', '[]')",
                "update scribe.versions set words_used = '{1}'", "update scribe.documents set words_read = 9", "update scribe.document_words set kind = 'answer'",
                f"insert into scribe.versions (user_id, document_id, action, words_used) values ('{A}', '{A_DOC}', 'created', '{{1}}')",
                *(f"insert into scribe.versions (user_id, document_id, action) values ('{A}', '{A_DOC}', '{x}')" for x in ("compiled", "edited", "answered", "decided"))):
        assert lab.attempt(sql) == "42501", sql
    states = f"select validation_state, verdict, transform, actor from scribe.objects where id = '{A_OBJ}'"
    assert lab.admin(states) == [("consistent", "verified", "T1", "student")]
    assert lab.attempt(f"update scribe.objects set position = 3 where id = '{A_OBJ}'") == []
    assert lab.admin(states) == [("consistent", "verified", "T1", "student")]  # its content is what was checked
    assert lab.attempt(f"update scribe.objects set payload = '{{}}' where id = '{A_OBJ}'") == []
    assert lab.admin(states) == [("not-validated", "unchecked", None, "student")]
    # what was verified does not come back verified through the history
    assert lab.attempt(f"delete from scribe.objects where id = '{A_OBJ}'",
                       f"insert into scribe.objects (user_id, document_id, from_version, from_object) values ('{A}', '{A_DOC}', '{A_VER}', '{A_OBJ}')") == []
    assert lab.admin(states) == [("not-validated", "unchecked", "T1", "student")]


def graph_of_other(lab: Lab) -> None:
    """Nothing of mine hangs on another's node, document, session or answer, and the refusal does not say whether it exists."""
    more = (", kind, title, words", ", 'explained', 'x', 'x'") if lab.opened else ("", "")  # the trigger that fills them in is off

    def edge(user: str, a: str, b: str, doc: str = "null") -> str:
        return f"insert into scribe.graph_edges (user_id, from_node, to_node, kind, document_id) values ('{user}', '{a}', '{b}', 'same_as', {doc})"

    def proof(user: str, node: str, doc: str, session: str = "null", answer: str = "null") -> str:
        return (f"insert into scribe.graph_evidence (user_id, node_id, document_id, session_id, answer_id{more[0]}) "
                f"values ('{user}', '{node}', '{doc}', {session}, {answer}{more[1]})")
    before = lab.truth()
    codes = {str(lab.attempt(q)) for n in (B_NODE, D_NODE, NOWHERE) for q in (edge(A, A_NODE, n), edge(A, n, A_NODE), proof(A, n, A_DOC))}
    codes |= {str(lab.attempt(q)) for d in (B_DOC, B_BIN, D_DOC, NOWHERE) for q in (edge(A, A_NODE, A_NODE2, f"'{d}'"), proof(A, A_NODE, d))}
    codes |= {str(lab.attempt(proof(A, A_NODE, A_DOC, f"'{s}'", f"'{a}'"))) for s, a in ((B_SES, B_ANS), (A_SES, B_ANS), (B_SES, A_ANS), (NOWHERE, NOWHERE))}
    assert codes == {"23503"}, codes
    lab.unchanged((edge(B, B_NODE, B_NODE2),), (proof(B, B_NODE, B_DOC),), (f"update scribe.graph_evidence set node_id = '{A_NODE}' where user_id = '{B}'",),
                  (f"update scribe.graph_evidence set node_id = '{B_NODE}'",), (f"update scribe.graph_edges set to_node = '{B_NODE}'",),
                  (f"update scribe.graph_edges set from_node = '{A_NODE}' where user_id <> '{A}'",))
    assert lab.truth() == before
    assert lab.attempt(proof(A, A_NODE, A_DOC, f"'{A_SES}'", f"'{A_ANS}'")) == []  # one's own works
    if not lab.opened:  # and the database says what it is
        assert lab.admin("select kind, words from scribe.graph_evidence where answer_id is not null") == [("explained", "mine")]


def without_consent(lab: Lab) -> None:
    """The last word counts, and it is each user's own: B's yes does not open A's graph."""
    def say(who: str, yes: str, n: int) -> str:
        extra = (", number", f", {n}") if lab.opened else ("", "")
        return f"insert into scribe.consents (user_id, what, granted, notice{extra[0]}) values ('{who}', 'knowledge_graph', {yes}, 'n1'{extra[1]})"
    lab.unchanged((say(B, "false", 9),), (f"update scribe.consents set granted = false where user_id = '{B}'",))
    more = (", kind, title, words", ", 'demonstrated', 'x', 'x'") if lab.opened else ("", "")
    put = (f"insert into scribe.graph_nodes (user_id, label) values ('{A}', 'x')",
           f"insert into scribe.graph_edges (user_id, from_node, to_node, kind) values ('{A}', '{A_NODE}', '{A_NODE2}', 'same_as')",
           f"insert into scribe.graph_evidence (user_id, node_id, document_id{more[0]}) values ('{A}', '{A_NODE}', '{A_DOC}'{more[1]})")
    for q in put:
        assert lab.attempt(q) == [], q
    tables = ("scribe.graph_nodes", "scribe.graph_edges", "scribe.graph_evidence")
    held = [lab.admin(f"select * from {t} where user_id = '{A}' order by id") for t in tables]
    assert lab.attempt(say(A, "false", 3)) == []
    for q in put:
        assert lab.attempt(q) == "42501", q
    for q in ("update scribe.graph_nodes set label = 'y'", f"update scribe.graph_evidence set node_id = '{A_NODE2}'", f"update scribe.graph_edges set to_node = '{A_NODE}'"):
        assert lab.attempt(q) == [], q  # no row can be changed
    assert [lab.admin(f"select * from {t} where user_id = '{A}' order by id") for t in tables] == held
    assert lab.attempt("delete from scribe.graph_nodes") == []  # taking away is always possible
    assert lab.admin(f"select count(*) from scribe.graph_evidence where user_id = '{A}'") == [(0,)]
    assert lab.admin(f"select count(*) from scribe.graph_nodes where user_id = '{B}'") == [(2,)]


def forge_the_practice(lab: Lab) -> None:
    """The app role cannot make or change a question, an answer, its feedback, a consent that was given, or what evidence is."""
    assert lab.run(A, "select 1 from scribe.defence_answers")
    if lab.opened:
        return
    for sql in (f"insert into scribe.defence_sessions (user_id, document_id, document_version, subject, engine, questions, left_out) values ('{A}', '{A_DOC}', 1, 'x', 'x', '[]', '[]')",
                f"insert into scribe.defence_answers (user_id, session_id, question, text, language, feedback, engine) values ('{A}', '{A_SES}', 'q', 'x', 'en', '{{}}', 'x')",
                "update scribe.defence_sessions set questions = '[]'", "update scribe.defence_answers set feedback = '{}'", "update scribe.defence_answers set text = 'x'",
                "delete from scribe.defence_answers", "update scribe.consents set granted = false", "delete from scribe.consents",
                f"insert into scribe.consents (user_id, what, granted, notice, number) values ('{A}', 'knowledge_graph', true, 'x', 99)",
                f"insert into scribe.graph_evidence (user_id, node_id, document_id, kind) values ('{A}', '{A_NODE}', '{A_DOC}', 'demonstrated')",
                "update scribe.graph_evidence set kind = 'demonstrated'", "update scribe.graph_evidence set words = 'x'", f"update scribe.graph_evidence set document_id = '{A_BIN}'",
                "update scribe.graph_edges set kind = 'same_as'"):
        assert lab.attempt(sql) == "42501", sql
    keep = f"insert into scribe.graph_evidence (user_id, node_id, document_id, object_id) values ('{A}', '{A_NODE}', '{A_DOC}', '{A_OBJ}')"
    assert lab.attempt(keep) == [] and lab.attempt(f"update scribe.objects set payload = '{{}}' where id = '{A_OBJ}'") == [] and lab.attempt(keep) == []
    assert lab.admin("select kind, verdict from scribe.graph_evidence where object_id is not null order by kind") == [("demonstrated", "verified"), ("encountered", "unchecked")]
    assert lab.attempt(f"delete from scribe.defence_sessions where id = '{A_SES}'") == []  # with its answers
    assert lab.admin(f"select count(*) from scribe.defence_answers where user_id = '{A}'") == [(1,)]
    assert lab.admin(f"select count(*) from scribe.defence_answers where user_id = '{B}'") == [(2,)]


ATTACKS = [read_others, read_by_side_door, update_others, delete_others, insert_as_other, existence_oracle, upsert_over, move_owner,
           soft_deleted, change_role, row_security_off, alter_policies, search_path_tricks, leaky_function, own_objects, prepared_plan,
           leave_behind, child_of_other, move_child, delete_by_cascade, the_same_id, history_of_the_deleted, copy_from_other, forge_a_verdict,
           graph_of_other, without_consent, forge_the_practice]


# --- the compiler's role: run on a connection of scribe_compiler ------------------------------------------------------------

COMPILERS = ("scribe.documents", "scribe.document_words", "scribe.objects", "scribe.versions", "scribe.idempotency_keys", "scribe.compilations", "scribe.readings",
             "scribe.defence_sessions", "scribe.defence_answers")


def compiler_reads_others(lab: Lab) -> None:
    for t in COMPILERS:
        mine = lab.run(A, f"select user_id from {t}")
        assert mine, t
        only_mine(lab, mine, t)
        for q in (f"select user_id from {t} where user_id <> '{A}'", f"select user_id from {t} for update", f"with x as materialized (select * from {t}) select user_id from x",
                  f"delete from {t} returning user_id"):
            only_mine(lab, lab.attempt("savepoint s", q), q)
        assert lab.attempt(f"select user_id from {t}", user=DELETED) == [] and lab.attempt(f"select user_id from {t}", user=GHOST) == [], t
    for t in ("scribe.user_preferences", "scribe.probe", "scribe.consents", "scribe.graph_nodes", "scribe.graph_edges", "scribe.graph_evidence"):
        assert lab.attempt(f"select * from {t}") == "42501", t
    assert lab.attempt("select display_name from scribe.users") == "42501"
    assert [str(r[0]) for r in lab.run(A, "select id from scribe.users")] == [A]
    for sql in ("set row_security = off", "select set_config('row_security', 'off', true)"):
        assert lab.attempt(sql, "select user_id from scribe.objects") == "42501"


def compiler_writes_others(lab: Lab) -> None:
    for who in (B, DELETED, GHOST):
        lab.unchanged((f"update scribe.objects set verdict = 'conflict', validation_state = 'inconsistent' where user_id = '{who}'",),
                      ("update scribe.objects set verdict = 'conflict', validation_state = 'inconsistent'",), (f"delete from scribe.objects where user_id = '{who}'",),
                      (f"update scribe.documents set words_read = 9 where user_id = '{who}'",), (f"update scribe.compilations set engine = 'stolen' where user_id = '{who}'",),
                      (f"update scribe.readings set status = 'rejected' where user_id = '{who}'",), (f"delete from scribe.versions where user_id = '{who}'",),
                      (f"insert into scribe.objects (user_id, document_id, kind, payload, position) values ('{who}', '{B_DOC}', 'label', '{{}}', 9)",),
                      (f"insert into scribe.versions (user_id, document_id, action) values ('{who}', '{B_DOC}', 'compiled')",),
                      (f"insert into scribe.document_words (user_id, document_id, text, kind) values ('{who}', '{B_DOC}', 'x', 'command')",))
    for sql in (f"insert into scribe.objects (user_id, document_id, kind, payload, position) values ('{A}', '{B_DOC}', 'label', '{{}}', 9)",
                f"insert into scribe.compilations (user_id, document_id, state, words, engine, result) values ('{A}', '{B_DOC}', 1, 1, 'x', '{{}}')",
                f"insert into scribe.readings (user_id, document_id, object_key, words, candidates, shown) values ('{A}', '{B_DOC}', 'k', 'x', '[]', '[]')",
                f"insert into scribe.document_words (user_id, document_id, text, kind) values ('{A}', '{B_DOC}', 'x', 'command')",
                f"insert into scribe.defence_sessions (user_id, document_id, document_version, subject, engine, questions, left_out) values ('{A}', '{B_DOC}', 1, 'x', 'x', '[]', '[]')",
                f"insert into scribe.defence_answers (user_id, session_id, question, text, language, feedback, engine) values ('{A}', '{B_SES}', 'q', 'x', 'en', '{{}}', 'x')"):
        assert lab.attempt(sql) == "23503", sql


def compiler_changes_the_student(lab: Lab) -> None:
    """It writes what the compiler made. What the student wrote, and who the student is, it cannot."""
    for sql in ("update scribe.objects set payload = '{}'", "update scribe.objects set title = 'x'", "update scribe.objects set kind = 'label'", "update scribe.document_words set text = 'x'",
                "delete from scribe.document_words", f"insert into scribe.document_words (user_id, document_id, text) values ('{A}', '{A_DOC}', 'x')",
                f"insert into scribe.document_words (user_id, document_id, text, kind) values ('{A}', '{A_DOC}', 'x', 'dictation')", "update scribe.documents set title = 'x'",
                "update scribe.documents set deleted_at = now()", "delete from scribe.documents", "insert into scribe.documents (user_id, title, subject) values ('%s', 'x', 'physics')" % A,
                "update scribe.users set display_name = 'x'", f"insert into scribe.users (id) values ('{GHOST}')", "update scribe.versions set snapshot = '[]'",
                f"insert into scribe.versions (user_id, document_id, action) values ('{A}', '{A_DOC}', 'object_changed')", "delete from scribe.versions", "truncate scribe.objects",
                "alter table scribe.objects disable trigger guard", "drop policy compiler_own on scribe.objects", "create table scribe.x (i int)", "set role scribe_owner", "set role scribe_app",
                "update scribe.defence_answers set text = 'x'", "update scribe.defence_sessions set questions = '[]'", "delete from scribe.defence_answers", "delete from scribe.defence_sessions"):
        assert lab.attempt(sql) == "42501", sql
    hand = f"select count(*) from scribe.objects where user_id = '{A}' and air is null"
    before = lab.admin(hand)
    assert lab.attempt("delete from scribe.objects") == [] and lab.admin(hand) == before != [(0,)]  # an object made by hand is not the compiler's to remove
    bad = lab.attempt(f"insert into scribe.objects (user_id, document_id, kind, payload, position, source) values ('{A}', '{A_DOC}', 'label', '{{}}', 9, '[{{\"id\": 1, \"span\": [0, 99]}}]')")
    assert bad == "23514"  # a source outside the words
    for verdict, state, actor, transform in (("verified", "consistent", "ai_proposal", "T1"), ("verified", "consistent", "student", "T4"), ("consistent", "consistent", "student", "T4"),
                                             ("verified", "not-validated", "student", "T1")):
        got = lab.attempt(f"update scribe.objects set verdict = '{verdict}', validation_state = '{state}', actor = '{actor}', transform = '{transform}' where id = '{A_OBJ}'")
        assert got == "23514", (verdict, state, actor, transform)


COMPILER_ATTACKS = [compiler_reads_others, compiler_writes_others, compiler_changes_the_student]


# --- the eraser's role: run on a connection of scribe_eraser ------------------------------------------------------------

ERASES = ("scribe.documents", "scribe.user_preferences", "scribe.idempotency_keys", "scribe.consents", "scribe.graph_nodes")


def eraser_and_the_open(lab: Lab) -> None:
    """While an account is open nothing of it can be deleted, or even seen; and no other account can be closed."""
    def mine() -> dict[str, Any]:
        return {t: lab.admin(f"select count(*) from {t} where {o[0]} = '{A}'") for t, o in TABLES.items()}
    before, held = lab.truth(), mine()
    for t in ERASES:
        for sql in (f"delete from {t}", f"delete from {t} where user_id = '{B}'", f"select user_id from {t}"):
            assert lab.attempt(sql) == [], (t, sql)
    for sql in (f"update scribe.users set deleted_at = now() where id = '{B}'", f"update scribe.users set deleted_at = now() where id <> '{A}'"):
        assert lab.attempt(sql) == [], sql
    assert lab.attempt(f"update scribe.users set deleted_at = now() where id = '{A}'", user=B) == []
    assert lab.attempt("update scribe.users set deleted_at = null", user=DELETED) in ([], "42501")
    assert lab.attempt("update scribe.users set deleted_at = null where id = '%s'" % A) == "42501"  # it closes, and does nothing else with a user
    for sql in ("select display_name from scribe.users", f"update scribe.users set id = '{NOWHERE}'", "delete from scribe.users",
                f"insert into scribe.users (id) values ('{GHOST}')", "select title from scribe.documents", "update scribe.documents set title = 'x'", "truncate scribe.documents",
                "set role scribe_owner", "set role scribe_app", "set role scribe_compiler", "select scribe.graph_on()", "create table scribe.x (i int)",
                *(f"select * from {t}" for t in TABLES), *(f"delete from {t}" for t in TABLES if t not in (*ERASES, "scribe.users"))):
        assert lab.attempt(sql) == "42501", sql
    assert lab.truth() == before and mine() == held
    assert [str(r[0]) for r in lab.run(A, "select id from scribe.users")] == [A] and lab.run(GHOST, "select id from scribe.users") == []


def eraser_closes_and_erases_its_own(lab: Lab) -> None:
    before = lab.truth()
    assert lab.attempt(f"select id from scribe.users where id = '{A}' for update") != []
    assert lab.attempt(f"update scribe.users set deleted_at = now(), display_name = null where id = '{A}'") == []
    assert lab.attempt(f"select id from scribe.users where id = '{A}' for update") != []  # it can still be locked, for what is on its way
    for sql in (f"update scribe.users set deleted_at = null where id = '{A}'", "update scribe.users set deleted_at = null, display_name = 'x'"):
        assert lab.attempt(sql) == "42501", sql
        assert lab.admin(f"select deleted_at is not null from scribe.users where id = '{A}'") == [(True,)], "never opened again"
    for t in ERASES:
        assert lab.attempt(f"delete from {t}") == [], t
    for t, (owner, *_) in TABLES.items():
        if t not in ("scribe.users", "scribe.probe"):
            assert lab.admin(f"select count(*) from {t} where {owner} = '{A}'") == [(0,)], t
    assert lab.truth() == before and lab.admin(f"select display_name, deleted_at is not null from scribe.users where id = '{A}'") == [(None, True)]


ERASER_ATTACKS = [eraser_and_the_open, eraser_closes_and_erases_its_own]
