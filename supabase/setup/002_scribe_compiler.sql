-- SCRIBE's third database role on Supabase, for migration 0003. For the project's owner to read, then run in the SQL editor (it runs as
-- `postgres`), after 001_scribe_roles.sql and before the migrations. Running it again is harmless. It has NEVER been run on Supabase: only on
-- a local PostgreSQL 16 made to look like it (a simulation).
--
--   scribe_compiler  writes what the compiler made: verdicts, classes, makers, sources. Owns nothing, belongs to no role, cannot get around
--                    row security. No role of SCRIBE belongs to it, so scribe_app cannot become it: it signs in by itself.
--
-- No password is set here: until one is, it cannot sign in. `python -m devtools.scram compiler` (in backend/) prints one statement for it.
-- It changes nothing of the other two roles and nothing of Supabase's. Undo: 002_scribe_compiler_undo.sql.

do $setup$
declare
  r pg_catalog.pg_roles;
  bad text;
begin
  if pg_catalog.current_setting('server_version_num')::int < 160000 then
    raise exception 'SCRIBE setup needs PostgreSQL 16 or newer';
  end if;
  if (select pg_catalog.count(*) from pg_catalog.pg_roles where rolname in ('scribe_owner', 'scribe_app')) <> 2 then
    raise exception 'run 001_scribe_roles.sql first: nothing was changed';
  end if;

  select * into r from pg_catalog.pg_roles where rolname = 'scribe_compiler';
  if not found then
    create role scribe_compiler login noinherit nosuperuser nobypassrls nocreaterole nocreatedb noreplication;
  else
    if r.rolsuper or r.rolbypassrls or r.rolreplication then
      raise exception 'the role scribe_compiler exists and could get around row security: nothing was changed';
    end if;
    if not r.rolcanlogin or r.rolinherit or r.rolcreaterole or r.rolcreatedb then
      alter role scribe_compiler login noinherit nocreaterole nocreatedb;
    end if;
  end if;

  select pg_catalog.string_agg(pg_catalog.pg_get_userbyid(m.roleid)::text, ', ') into bad
    from pg_catalog.pg_auth_members m where m.member = (select oid from pg_catalog.pg_roles where rolname = 'scribe_compiler');
  if bad is not null then
    raise exception 'the role scribe_compiler is a member of %: nothing was changed', bad;
  end if;
  select pg_catalog.string_agg(u.rolname::text, ', ') into bad
    from pg_catalog.pg_auth_members m join pg_catalog.pg_roles u on u.oid = m.member
    where m.roleid = (select oid from pg_catalog.pg_roles where rolname = 'scribe_compiler') and u.rolname <> current_user and not u.rolsuper;
  if bad is not null then
    raise exception '% can act as the role scribe_compiler: nothing was changed', bad;
  end if;

  execute pg_catalog.format('grant connect on database %I to scribe_compiler', pg_catalog.current_database());
  if pg_catalog.has_database_privilege('scribe_compiler', pg_catalog.current_database(), 'CREATE') then
    raise exception 'scribe_compiler may create schemas in this database, which it must not: nothing was changed';
  end if;
end
$setup$;

-- What there is now. Expect may_sign_in true and the next six false.
select r.rolname as role, r.rolcanlogin as may_sign_in, r.rolsuper as superuser, r.rolbypassrls as bypasses_row_security, r.rolcreaterole as makes_roles,
       r.rolcreatedb as makes_databases, r.rolreplication as replication, r.rolinherit as inherits
from pg_catalog.pg_roles r where r.rolname = 'scribe_compiler';
