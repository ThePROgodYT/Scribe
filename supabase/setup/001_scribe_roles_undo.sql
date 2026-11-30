-- Undoes 001_scribe_roles.sql AND the migrations: it DELETES the schema `scribe` WITH ALL ACCOUNTS in it, and the two roles.
-- For the project's owner, in the SQL editor. Stop the SCRIBE service first. It has NEVER been run on Supabase, only on the local simulation.
-- It removes only what the two roles own or were granted in this database. On an error, nothing is changed.

do $undo$
declare
  name text;
begin
  foreach name in array array['scribe_owner', 'scribe_app'] loop  -- in this order: the owner granted things to the other
    if exists (select 1 from pg_catalog.pg_roles where rolname = name) then
      execute pg_catalog.format('grant %I to %I with inherit true, set true', name, current_user);  -- whoever made the role may
      execute pg_catalog.format('drop owned by %I cascade', name);
      execute pg_catalog.format('drop role %I', name);
    end if;
  end loop;
end
$undo$;

select pg_catalog.count(*) as roles_left from pg_catalog.pg_roles where rolname in ('scribe_owner', 'scribe_app');
