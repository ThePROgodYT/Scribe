"""All of one's own data, and closing an account. backend/README.md says what each holds, keeps and cannot do.

The data is read as scribe_app, under row security like everything else. Closing is done by scribe_eraser, whose policies let it close the
account of this transaction's user, and then delete the rows of an account that is closed. No SECURITY DEFINER function is involved, and
scribe_app can do neither.
"""
from __future__ import annotations

import os
import tempfile
import threading
import zipfile
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import StreamingResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from ..trust.api import Json
from .compiled import js
from .document_routes import Based, _query, mine
from .documents import not_found, path_id
from .errors import ApiError, in_exam_now
from .payloads import invalid
from .routes import Body, The, Who, no_exam_credentials, rate, read

router = APIRouter(prefix="/api/v1", dependencies=[Depends(no_exam_credentials), Depends(rate)])

# Every table of the schema is in one of these (a test looks): a table that is not here would be missing from what a user gets.
OF_ACCOUNT = ("user_preferences", "consents", "idempotency_keys", "graph_nodes", "graph_edges", "graph_evidence")
OF_DOCUMENT = ("document_words", "objects", "versions", "compilations", "readings", "defence_sessions")
# of an exam, and which of its rows are this user's: an examiner's papers, a candidate's own sittings once they have started. Ids of the other side are left out.
MINE = "(e.examiner_id = :u or (e.candidate_id = :u and e.started_at is not null))"
OF_EXAM = {"exam_words": "t.candidate_id = :u", "exam_ops": "t.candidate_id = :u", "exam_answers": "t.candidate_id = :u", "exam_log": "true", "exam_invites": "t.examiner_id = :u",
           "exam_tokens": "e.candidate_id = :u", "exam_revocations": "e.candidate_id = :u", "exam_requests": "t.user_id = :u"}
NO_IDS = "- 'examiner_id' - 'candidate_id' - 'user_id' - 'used_by' - 'code_hash'"
PART = 64 * 1024 * 1024  # of one answer, before it is packed
_one = threading.BoundedSemaphore(1)
KEPT = ["The id of your account and the times it was made and closed, so that the account cannot be opened again by a token that is still valid.",
        "The record of every exam you sat or ran, whole, with your words in it, under the ids of the two accounts and the name the examiner wrote: it is the examining body's record, and a signed "
        "chain with a hole in it proves nothing. Nobody can open it here while the examiner's account is closed; the server's administrator can."]


@router.get("/me/data")
def my_data(request: Request, api: The, who: Who) -> Response:
    q = _query(request, "after")
    after = path_id(q["after"]) if "after" in q else UUID(int=0)
    if not _one.acquire(timeout=5):
        raise ApiError("busy", "Another account's data is being packed; retry shortly.")
    try:
        with mine(api, who) as d:
            f = _pack(d.s, who, after, whole_account="after" not in q, api=api)
    finally:
        _one.release()

    def send() -> Iterator[bytes]:
        with f:  # the file has no name, and is gone when it is closed
            while part := f.read(65536):
                yield part
    return StreamingResponse(send(), media_type="application/zip", headers={
        "Content-Disposition": 'attachment; filename="scribe-my-data.zip"', "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


def _pack(s: Session, who: Any, after: UUID, whole_account: bool, api: Any) -> Any:
    def rows(sql: str, **kw: Any) -> list[Any]:
        return list(s.execute(text(sql), {"u": who.user_id, **kw}).scalars())

    f = tempfile.SpooledTemporaryFile(max_size=8 * 1024 * 1024)
    try:
        with zipfile.ZipFile(f, "w", zipfile.ZIP_DEFLATED) as z:
            size = 0

            def put(name: str, value: Any) -> None:
                nonlocal size
                data = js(value).encode()
                size += len(data)
                z.writestr(name, data)
            if whole_account:
                put("account.json", {"email_of_the_token": who.email, "user": rows("select to_jsonb(t) from scribe.users t where id = :u")[0],
                                     **{t: rows(f"select to_jsonb(t) from scribe.{t} t where user_id = :u order by created_at") for t in OF_ACCOUNT}})
                if api.exam_problem() is None:
                    _exams(api, who, put)
            last, more = None, False
            for i in rows("select id from scribe.documents where user_id = :u and id > :a order by id", a=after):
                if size > PART and last:  # one document at least, or there would be no end
                    more = True
                    break
                one = s.execute(text("select jsonb_build_object('document', to_jsonb(d), " + ", ".join(
                    f"'{t}', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at, t.id), '[]') from scribe.{t} t where t.user_id = d.user_id and t.document_id = d.id)"
                    for t in OF_DOCUMENT) + ", 'defence_answers', (select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at, a.id), '[]') from scribe.defence_answers a join "
                    "scribe.defence_sessions x on x.user_id = a.user_id and x.id = a.session_id where a.user_id = d.user_id and x.document_id = d.id)) "
                    "from scribe.documents d where d.user_id = :u and d.id = :d"), {"u": who.user_id, "d": i}).scalar()
                if one is not None:  # it could be deleted meanwhile
                    put(f"documents/{i}.json", one)
                last = str(i)
            put("about.json", {"made_at": datetime.now(UTC).isoformat(), "complete": not more, "next": last if more else None,
                               "exams": "in exams/" if api.exam_problem() is None else "not here: exams are not configured on this server",
                               "what": "Everything that SCRIBE's database holds about this account. Not in it: the sign-in service's own record of you, and backups."})
        f.seek(0)
        return f
    except BaseException:
        f.close()
        raise


def _exams(api: Any, who: Any, put: Any) -> None:
    with api.exam_db.exam_session(who.user_id) as s:
        def rows(sql: str, **kw: Any) -> list[Any]:
            return list(s.execute(text(sql), {"u": who.user_id, **kw}).scalars())

        put("exams/account.json", {"examiners": rows("select to_jsonb(t) from scribe.examiners t where user_id = :u"), "exam_locks": rows(f"select to_jsonb(t) {NO_IDS} from scribe.exam_locks t where user_id = :u")})
        for i in rows(f"select e.id from scribe.exams e where {MINE} order by e.id"):
            one = {"exam": rows(f"select to_jsonb(e) {NO_IDS} || jsonb_build_object('role', case when e.examiner_id = :u then 'examiner' else 'candidate' end) from scribe.exams e "
                                f"where {MINE} and e.id = :i", i=i)[0]}
            for t, which in OF_EXAM.items():
                one[t] = rows(f"select to_jsonb(t) {NO_IDS} from scribe.{t} t join scribe.exams e on e.examiner_id = t.examiner_id and e.id = t.exam_id where e.id = :i and {MINE} and {which} order by to_jsonb(t)::text", i=i)
            put(f"exams/{i}.json", one)


class Close(Based):
    confirm: Literal["erase my account"]  # typed by the user
    data_exported: bool  # whether the user was offered their data first


def protected_accounts() -> set[str]:
    """Account ids (as GET /me shows them) that cannot be closed: a shared demo account, whose password is public. SCRIBE_PROTECTED_ACCOUNTS,
    comma separated; read on every call, so a change needs no restart of anything but the environment."""
    return {x.strip().lower() for x in os.environ.get("SCRIBE_PROTECTED_ACCOUNTS", "").split(",") if x.strip()}


@router.post("/me/close")
def close(api: The, who: Who, data: Body) -> Json:
    p = read(Close, data)
    if not p.data_exported:
        raise invalid(("body", "data_exported"), "true, when the user has their data or does not want it")
    if str(who.user_id) in protected_accounts():
        raise ApiError("policy_forbidden", "This is the shared demo account. It cannot be closed, so that it stays there for everyone.", reason="demo_account")
    db = api.eraser_db
    with db.user_session(who.user_id) as s:
        u = s.execute(text("select version, deleted_at from scribe.users where id = :u for update"), {"u": who.user_id}).mappings().one_or_none()
        if u is None:
            if s.execute(text("select 1 from scribe.exam_locks where examiner_id = :u and until > now()"), {"u": who.user_id}).first():
                raise in_exam_now()  # its exam is being sat by someone
            raise not_found()
        if u["deleted_at"] is None:
            if u["version"] != p.base_version:
                raise ApiError("stale_base", "Your account was changed elsewhere. Read it again and repeat this.", head_version=u["version"])
            s.execute(text("update scribe.users set deleted_at = now(), display_name = null where id = :u"), {"u": who.user_id})
        # what was being written at that moment has either committed, and is seen here, or is refused (still_open, migration 0004)
        for t in ERASED:
            s.execute(text(f"delete from scribe.{t} where user_id = :u"), {"u": who.user_id})
    return Json({"closed": True, "kept": KEPT, "sign_in": "Your sign-in itself belongs to the sign-in service and was not deleted by this. Signing in again opens nothing here."})


ERASED = ("documents", "graph_nodes", "consents", "idempotency_keys", "user_preferences")  # what hangs on them goes with them
