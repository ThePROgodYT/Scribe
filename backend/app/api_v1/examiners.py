"""Who may make exams. For an administrator of the server, as scribe_owner; nothing that serves requests can do this.

    python -m app.api_v1.examiners grant | revoke | show ACCOUNT_ID

ACCOUNT_ID is the `id` that GET /api/v1/me shows to its own user: SCRIBE stores no address that could name an account. The account must have signed
in once. Someone whose grant is revoked makes, changes and starts no exam; what they started they can still pause, close, sign off and read.
"""
from __future__ import annotations

import re
import sys

import psycopg

from .settings import Settings, SettingsError


def act(url: str, what: str, account: str) -> str:
    with psycopg.connect(url, connect_timeout=10) as c:
        c.execute("select set_config('scribe.user_id', %s, true), set_config('search_path', 'pg_catalog, pg_temp', true)", (account,))
        if what == "grant":
            c.execute("insert into scribe.examiners (user_id) values (%s) on conflict (user_id) do update set revoked_at = null", (account,))
        elif what == "revoke":
            c.execute("update scribe.examiners set revoked_at = now() where user_id = %s and revoked_at is null", (account,))
        r = c.execute("select revoked_at is null from scribe.examiners where user_id = %s", (account,)).fetchone()
    return "not an examiner" if r is None else "an examiner" if r[0] else "not an examiner any more"


def main(args: list[str]) -> int:
    if len(args) != 2 or args[0] not in ("grant", "revoke", "show") or not re.fullmatch(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}", args[1]):
        print(__doc__)
        return 2
    try:
        url = Settings.load().migration_url
    except SettingsError as e:
        print(e)
        return 1
    if not url:
        print("SCRIBE_MIGRATION_DATABASE_URL is not set.")
        return 1
    try:
        print(f"{args[1]} is {act(url, *args)}.")
    except psycopg.errors.ForeignKeyViolation:
        print("No account has this id here. Its user must sign in once first.")
        return 1
    except psycopg.Error as e:  # the driver's own messages name the host and the user
        print(f"The database refused (SQLSTATE {e.sqlstate}), nothing was changed." if e.sqlstate else "No connection to SCRIBE_MIGRATION_DATABASE_URL.")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
