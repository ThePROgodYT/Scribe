"""Alembic environment. Runs as the owner role of SCRIBE_MIGRATION_DATABASE_URL, never as the role of the service."""
from __future__ import annotations

from alembic import context
from sqlalchemy import create_engine, pool, text

from app.api_v1.db import sqlalchemy_url
from app.api_v1.models import SCHEMA, Base
from app.api_v1.settings import Settings

if context.is_offline_mode():
    raise SystemExit("Offline SQL is not supported: the migrations check the role they grant to.")

url = context.config.attributes.get("url") or Settings.load().migration_url
if not url:
    raise SystemExit("SCRIBE_MIGRATION_DATABASE_URL is not set.")

engine = create_engine(sqlalchemy_url(url), poolclass=pool.NullPool, hide_parameters=True, connect_args={"connect_timeout": 15})
try:
    with engine.begin() as connection:  # one transaction: a migration happens whole or not at all
        connection.execute(text("set local search_path = pg_catalog, pg_temp"))
        if not connection.execute(text("select to_regnamespace(:s) is not null"), {"s": SCHEMA}).scalar():
            connection.execute(text(f"create schema {SCHEMA}"))
        context.configure(connection=connection, target_metadata=Base.metadata, version_table_schema=SCHEMA, include_schemas=True,
                          compare_type=True)
        with context.begin_transaction():
            context.run_migrations()
finally:
    engine.dispose()
