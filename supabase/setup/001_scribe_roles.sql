-- SCRIBE's two database roles on Supabase. For the project's owner to read, then run in the SQL editor (it runs as `postgres`).
-- Running it again is harmless. It has NEVER been run on Supabase: only on a local PostgreSQL 16 made to look like it (a simulation).
--
--   scribe_owner  runs the migrations and owns the schema `scribe`.
--   scribe_app    serves the requests. Owns nothing, belongs to no role, cannot get around row security.
--
-- No password is set here: until one is, neither role can sign in with one. `python -m devtools.scram` (in backend/) prints two
-- statements that set them without the clear password.
--
-- What it does: creates the two roles, or checks and tightens them; lets scribe_owner make schemas in this database; nothing else.
-- What it does not do: it revokes nothing from PUBLIC, anon, authenticated, service_role or any Supabase role, because Supabase's own
-- services may rely on it, and it changes no schema. What that leaves open is in backend/README.md.
-- Undo: 001_scribe_roles_undo.sql.

do $setup$
declare
  name text;
  r pg_catalog.pg_roles;
  bad text;
begin
  if pg_catalog.current_setting('server_version_num')::int < 160000 then
    raise exception 'SCRIBE setup needs PostgreSQL 16 or newer';
  end if;

  foreach name in array array['scribe_owner', 'scribe_app'] loop
    select * into r from pg_catalog.pg_roles where rolname = name;
    if not found then
      execute pg_catalog.format('create role %I login noinherit nosuperuser nobypassrls nocreaterole nocreatedb noreplication', name);
    else
      -- postgres cannot, or should not, take these away: someone gave them on purpose
      if r.rolsuper or r.rolbypassrls or r.rolreplication then
        raise exception 'the role % exists and could get around row security: nothing was changed', name;
      end if;
      if not r.rolcanlogin or r.rolinherit or r.rolcreaterole or r.rolcreatedb then
        execute pg_catalog.format('alter role %I login noinherit nocreaterole nocreatedb', name);
      end if;
    end if;

    select pg_catalog.string_agg(pg_catalog.pg_get_userbyid(m.roleid)::text, ', ') into bad
      from pg_catalog.pg_auth_members m where m.member = (select oid from pg_catalog.pg_roles where rolname = name);
    if bad is not null then
      raise exception 'the role % is a member of %: nothing was changed', name, bad;
    end if;
    -- Whoever is a member of them could act as them. PostgreSQL itself makes the creator of a role one.
    select pg_catalog.string_agg(u.rolname::text, ', ') into bad
      from pg_catalog.pg_auth_members m join pg_catalog.pg_roles u on u.oid = m.member
      where m.roleid = (select oid from pg_catalog.pg_roles where rolname = name) and u.rolname <> current_user and not u.rolsuper;
    if bad is not null then
      raise exception '% can act as the role %: nothing was changed', bad, name;
    end if;
  end loop;

  execute pg_catalog.format('grant connect, create on database %I to scribe_owner', pg_catalog.current_database());
  execute pg_catalog.format('grant connect on database %I to scribe_app', pg_catalog.current_database());

  -- a grant that grants nothing is only a warning, so look
  if not pg_catalog.has_database_privilege('scribe_owner', pg_catalog.current_database(), 'CREATE') then
    raise exception 'scribe_owner could not be given CREATE on this database: nothing was changed';
  end if;
  if pg_catalog.has_database_privilege('scribe_app', pg_catalog.current_database(), 'CREATE') then
    raise exception 'scribe_app may create schemas in this database, which it must not: nothing was changed';
  end if;
  if exists (select 1 from pg_catalog.pg_namespace n where n.nspname = 'scribe' and pg_catalog.pg_get_userbyid(n.nspowner) <> 'scribe_owner') then
    raise exception 'a schema scribe exists and is not owned by scribe_owner: nothing was changed';
  end if;
  if exists (select 1 from pg_catalog.pg_default_acl d where pg_catalog.pg_get_userbyid(d.defaclrole) = 'scribe_owner') then
    raise exception 'default privileges are set for scribe_owner, which would open its new tables: nothing was changed';
  end if;
end
$setup$;

-- What there is now. Expect may_sign_in true and the next six false. The last two say what the app role may do besides (backend/README.md).
select r.rolname as role, r.rolcanlogin as may_sign_in, r.rolsuper as superuser, r.rolbypassrls as bypasses_row_security, r.rolcreaterole as makes_roles,
       r.rolcreatedb as makes_databases, r.rolreplication as replication, r.rolinherit as inherits,
       pg_catalog.has_database_privilege(r.oid, pg_catalog.current_database(), 'TEMPORARY') as may_make_temporary_tables,
       pg_catalog.has_schema_privilege(r.oid, 'public', 'CREATE') as may_create_in_public
from pg_catalog.pg_roles r where r.rolname in ('scribe_owner', 'scribe_app') order by 1 desc;
