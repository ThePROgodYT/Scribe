"""Alembic, as the owner role.

    python -m app.api_v1.migrate upgrade | downgrade REVISION | revisions
"""
from __future__ import annotations

import sys
from collections.abc import Callable
from pathlib import Path

import psycopg
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import exc

from .settings import Settings, SettingsError

ROOT = Path(__file__).resolve().parents[2]


def config(url: str | None = None) -> Config:
    c = Config()
    c.set_main_option("script_location", str(ROOT / "migrations").replace("%", "%%"))
    c.attributes["url"] = url
    return c


def upgrade(url: str, revision: str = "head") -> None:
    command.upgrade(config(url), revision)


def downgrade(url: str, revision: str) -> None:
    command.downgrade(config(url), revision)


def revisions() -> list[str]:
    """Newest first."""
    return [r.revision for r in ScriptDirectory.from_config(config()).walk_revisions()]


def head() -> str:
    return ScriptDirectory.from_config(config()).get_current_head() or ""


def main(args: list[str]) -> int:
    try:
        url = Settings.load().migration_url
    except SettingsError as e:
        print(e)
        return 1
    if args == ["revisions"]:
        print("\n".join(revisions()))
    elif not url:
        print("SCRIBE_MIGRATION_DATABASE_URL is not set.")
        return 1
    elif args == ["upgrade"]:
        return _try(lambda: upgrade(url))
    elif len(args) == 2 and args[0] == "downgrade":
        return _try(lambda: downgrade(url, args[1]))
    else:
        print(__doc__)
        return 2
    return 0


def _try(work: Callable[[], None]) -> int:
    """The driver's own messages name the host, the user and paths, so they are not shown."""
    try:
        work()
    except (exc.SQLAlchemyError, psycopg.Error) as e:
        orig = getattr(e, "orig", None) or e
        state = getattr(orig, "sqlstate", None)
        if state == "P0001":  # raised by a migration itself, which quotes nothing
            print(f"Stopped, nothing was changed: {orig.diag.message_primary}")
        elif state:
            print(f"The database refused (SQLSTATE {state}), nothing was changed.")
        else:
            print("No connection to SCRIBE_MIGRATION_DATABASE_URL. Check the host, port 5432, the user name (role.project_ref on Supabase's pooler), the "
                  "password, and that sslrootcert is this server's CA file.")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
