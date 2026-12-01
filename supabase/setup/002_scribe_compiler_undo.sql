-- Undoes 002_scribe_compiler.sql: removes the role scribe_compiler, with what it was granted in this database and its policies. No row is
-- deleted. Run the migrations down to 0002 first (python -m app.api_v1.migrate downgrade 0002), or run 001_scribe_roles_undo.sql after this one.
-- For the project's owner, in the SQL editor, with the SCRIBE service stopped. It has NEVER been run on Supabase, only on the local simulation.

do $undo$
declare
  owner boolean := exists (select 1 from pg_catalog.pg_roles where rolname = 'scribe_owner');
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'scribe_compiler') then
    execute pg_catalog.format('grant scribe_compiler to %I with inherit true, set true', current_user);  -- whoever made the role may
    -- its rights were granted by the owner of the schema, so only as a member of that can they be taken away; it is put back as it was
    if owner then execute pg_catalog.format('grant scribe_owner to %I with inherit true, set true', current_user); end if;
    drop owned by scribe_compiler;
    drop role scribe_compiler;
    if owner then execute pg_catalog.format('grant scribe_owner to %I with inherit false, set false', current_user); end if;
  end if;
end
$undo$;

select pg_catalog.count(*) as roles_left from pg_catalog.pg_roles where rolname = 'scribe_compiler';
