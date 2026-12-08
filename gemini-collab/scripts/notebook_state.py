"""Track Gemini Notebook requests for the gemini-collab browser workflow."""

import argparse
import hashlib
import json
import os
import re
import secrets
import sqlite3
import sys
import time
from contextlib import contextmanager
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

HOST = "notebook.google.com"
DEFAULT_NOTEBOOK_ENV = "GEMINI_COLLAB_NOTEBOOK_URL"
NOTEBOOK_PATH = re.compile(
    r"/notebook/[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}"
)
# Keep historical and active requests in the same databases used by browser.mjs.
STATE_DIR = Path.home() / ".local" / "share" / "gemini-notebook-mcp" / "state"
PREPARE_SECONDS = 120
CLAIM_SECONDS = 45
DISPATCH_SECONDS = 200


class RequestError(RuntimeError):
    pass


@dataclass(frozen=True)
class NotebookRoute:
    notebook_url: str
    target_verified: bool
    browser: Literal["iab"] = "iab"


@dataclass(frozen=True)
class RequestReceipt:
    request_id: str
    marker: str
    notebook_url: str
    state: Literal[
        "prepared", "claimed", "dispatching", "unconfirmed",
        "completed", "failed_before_submit", "abandoned",
    ]
    failure: str | None
    reply_chars: int | None
    reply_footer: str | None
    question_hash: str
    state_detail: Literal["notebook_busy"] | None = None
    can_click: bool | None = None
    claim_token: str | None = None
    click_before: float | None = None
    tab_id: str | None = None
    abandon_after: float | None = None


def normalize_notebook_url(address: str | None) -> str | None:
    if not isinstance(address, str):
        return None
    try:
        url = urlsplit(address)
        path = url.path.removesuffix("/")
        if (
            url.scheme == "https"
            and url.hostname == HOST
            and url.port in (None, 443)
            and url.username is None
            and url.password is None
            and NOTEBOOK_PATH.fullmatch(path)
        ):
            return f"https://{HOST}{path}"
    except ValueError:
        return None
    return None


def selected_notebook(notebook_url: str | None) -> str:
    if notebook_url is None:
        notebook_url = os.environ.get(DEFAULT_NOTEBOOK_ENV)
    if notebook_url is None:
        raise RequestError(f"NOTEBOOK_URL_REQUIRED 请传 notebook_url 或设置 {DEFAULT_NOTEBOOK_ENV}。")
    target = normalize_notebook_url(notebook_url)
    if target is None:
        raise RequestError("NOTEBOOK_URL_INVALID 需要受支持的 Gemini 笔记本 HTTPS 链接。")
    return target


def verify_observed_url(observed_url: str | None, notebook_url: str) -> None:
    if normalize_notebook_url(observed_url) != notebook_url:
        raise RequestError("NOTEBOOK_MISMATCH 当前页面与本轮选定的笔记本不符。")


def route(
    observed_url: str | None = None,
    notebook_url: str | None = None,
    request_id: str | None = None,
) -> NotebookRoute:
    """选择用户指定、项目已核验或默认的笔记本，也可用旧编号定位原会话。"""
    if request_id is None:
        target = selected_notebook(notebook_url)
    else:
        with transaction(project=is_project_request(request_id)) as db:
            target = read_request(db, request_id)["notebook_url"]
        if notebook_url is not None and selected_notebook(notebook_url) != target:
            raise RequestError("NOTEBOOK_MISMATCH 指定的笔记本与原请求不符。")
    if observed_url is not None:
        verify_observed_url(observed_url, target)
    return NotebookRoute(notebook_url=target, target_verified=observed_url is not None)


def digest(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def is_project_request(request_id: str) -> bool:
    if not isinstance(request_id, str) or not request_id:
        raise RequestError("REQUEST_ID_INVALID 需要本轮请求编号。")
    return request_id.startswith("G-")


def marker(request_id: str) -> str:
    if is_project_request(request_id):
        return f"【Gemini 协作 {request_id}】"
    return f"[Codex 请求 {request_id}]"


@contextmanager
def transaction(*, project: bool = False):
    STATE_DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
    # The request ID prefix selects the existing database for this notebook.
    filename = "project-requests.sqlite3" if project else "requests.sqlite3"
    db = sqlite3.connect(STATE_DIR / filename)
    db.row_factory = sqlite3.Row
    try:
        with db:
            db.execute("BEGIN IMMEDIATE")
            db.execute(
                """CREATE TABLE IF NOT EXISTS requests (
                    seq INTEGER PRIMARY KEY,
                    id TEXT UNIQUE NOT NULL,
                    question_hash TEXT NOT NULL,
                    state TEXT NOT NULL,
                    updated REAL NOT NULL,
                    claim_token TEXT,
                    failure TEXT,
                    reply_chars INTEGER,
                    claim_tab TEXT,
                    reply_footer TEXT,
                    notebook_url TEXT NOT NULL
                )"""
            )
            columns = {row["name"] for row in db.execute("PRAGMA table_info(requests)")}
            if "claim_tab" not in columns:
                db.execute("ALTER TABLE requests ADD COLUMN claim_tab TEXT")
            if "reply_footer" not in columns:
                db.execute("ALTER TABLE requests ADD COLUMN reply_footer TEXT")
            if "notebook_url" not in columns:
                has_history = db.execute("SELECT 1 FROM requests LIMIT 1").fetchone() is not None
                legacy_url = selected_notebook(None) if has_history else ""
                default_notebook = db.execute("SELECT quote(?)", (legacy_url,)).fetchone()[0]
                db.execute(
                    f"ALTER TABLE requests ADD COLUMN notebook_url TEXT NOT NULL DEFAULT {default_notebook}"
                )
            db.execute(
                "CREATE INDEX IF NOT EXISTS notebook_question_history "
                "ON requests (notebook_url, question_hash, seq DESC)"
            )
            yield db
    finally:
        db.close()


def read_request(db, request_id: str):
    row = db.execute("SELECT * FROM requests WHERE id = ?", (request_id,)).fetchone()
    if row is None:
        raise RequestError("REQUEST_UNKNOWN 找不到这个请求编号。")
    return row


def abandon_after(row) -> float | None:
    # A lost browser acknowledgement can leave the click queued until the grant expires.
    if row["state"] == "unconfirmed" and row["claim_token"]:
        return row["updated"] + CLAIM_SECONDS
    return None


def receipt(row, **extra) -> RequestReceipt:
    return RequestReceipt(
        request_id=row["id"],
        marker=marker(row["id"]),
        notebook_url=row["notebook_url"],
        state=row["state"],
        failure=row["failure"],
        reply_chars=row["reply_chars"],
        reply_footer=row["reply_footer"],
        question_hash=row["question_hash"],
        abandon_after=abandon_after(row),
        **extra,
    )


def expire_requests(db, now: float) -> None:
    db.execute(
        """UPDATE requests SET state = 'failed_before_submit', failure = 'PREPARE_EXPIRED'
           WHERE state = 'prepared' AND updated < ?""",
        (now - PREPARE_SECONDS,),
    )
    db.execute(
        """UPDATE requests SET state = 'failed_before_submit', failure = 'CLAIM_EXPIRED',
           claim_token = NULL, claim_tab = NULL
           WHERE state = 'claimed' AND updated <= ?""",
        (now - CLAIM_SECONDS,),
    )
    db.execute(
        """UPDATE requests SET state = 'unconfirmed', failure = 'DISPATCH_EXPIRED'
           WHERE state = 'dispatching' AND updated < ?""",
        (now - DISPATCH_SECONDS,),
    )


def footer_instruction(footer: str) -> str:
    return f"\n\n[回读校验] 正文写完后，另起一行原样输出 {footer}，作为最后一行。" if footer else ""


def uses_legacy_database(notebook_url: str) -> bool:
    # Keep new turns and deduplication with this notebook's existing history.
    if not (STATE_DIR / "requests.sqlite3").is_file():
        return False
    with transaction() as db:
        return db.execute(
            "SELECT 1 FROM requests WHERE notebook_url = ? LIMIT 1", (notebook_url,),
        ).fetchone() is not None


def prepare(
    question: str, observed_url: str, repeat_of: str | None = None,
    notebook_url: str | None = None,
) -> RequestReceipt:
    """在选定会话准备本轮。同一会话的已发送或未确认问题保留原编号。"""
    target = selected_notebook(notebook_url)
    verify_observed_url(observed_url, target)
    if not isinstance(question, str):
        raise RequestError("QUESTION_INVALID 需要问题文字。")
    question = question.replace("\r\n", "\n").replace("\r", "\n").strip()
    if not question:
        raise RequestError("QUESTION_EMPTY 问题不能为空。")
    question_hash = digest(question)
    project = not uses_legacy_database(target)
    with transaction(project=project) as db:
        now = time.time()
        expire_requests(db, now)
        previous = db.execute(
            "SELECT * FROM requests WHERE notebook_url = ? AND question_hash = ? ORDER BY seq DESC LIMIT 1",
            (target, question_hash),
        ).fetchone()
        repeat = (
            previous is not None
            and previous["state"] == "completed"
            and previous["id"] == repeat_of
        )
        if repeat_of is not None and not repeat:
            raise RequestError("REPEAT_MISMATCH 重问需要当前笔记本内同一个问题的已完成编号。")
        if previous is not None and previous["state"] in (
            "claimed", "dispatching", "unconfirmed", "completed", "abandoned",
        ) and not repeat:
            return receipt(previous)

        active = db.execute(
            """SELECT * FROM requests WHERE notebook_url = ?
               AND state IN ('prepared', 'claimed', 'dispatching', 'unconfirmed')
               AND id IS NOT ? ORDER BY seq LIMIT 1""",
            (target, previous["id"] if previous is not None and not repeat else None),
        ).fetchone()
        if active is not None:
            return receipt(active, state_detail="notebook_busy")
        if previous is not None and not repeat:
            request_id = previous["id"]
            db.execute(
                """UPDATE requests SET state = 'prepared', updated = ?, failure = NULL,
                   claim_token = NULL, claim_tab = NULL, reply_footer = ? WHERE id = ?""",
                (now, f"CODEX_REPLY_END_{request_id}", request_id),
            )
        else:
            request_id = ("G-" if project else "") + secrets.token_hex(8)
            db.execute(
                """INSERT INTO requests(id, notebook_url, question_hash, state, updated, reply_footer)
                   VALUES (?, ?, ?, 'prepared', ?, ?)""",
                (request_id, target, question_hash, now, f"CODEX_REPLY_END_{request_id}"),
            )
        return receipt(read_request(db, request_id))


def status(request_id: str, observed_url: str) -> RequestReceipt:
    """按编号查询状态；不领取许可，也不发问。"""
    with transaction(project=is_project_request(request_id)) as db:
        expire_requests(db, time.time())
        row = read_request(db, request_id)
        verify_observed_url(observed_url, row["notebook_url"])
        return receipt(row)


def claim(
    request_id: str, observed_url: str, draft: str, tab_id: str,
) -> RequestReceipt:
    """核对实际草稿，为该标签预留一张票，由内置浏览器流程持久化消费后点击。"""
    if not isinstance(tab_id, str) or not tab_id.strip():
        raise RequestError("TAB_REQUIRED 需要当前内置浏览器标签编号。")
    with transaction(project=is_project_request(request_id)) as db:
        now = time.time()
        expire_requests(db, now)
        row = read_request(db, request_id)
        verify_observed_url(observed_url, row["notebook_url"])
        if row["state"] != "prepared":
            return receipt(row, can_click=False)
        prefix = marker(request_id) + "\n\n"
        suffix = footer_instruction(row["reply_footer"])
        if not isinstance(draft, str) or not draft.startswith(prefix) or not draft.endswith(suffix):
            raise RequestError("DRAFT_CHANGED 当前草稿与本轮请求不一致。")
        body = draft[len(prefix):].removesuffix(suffix)
        if digest(body) != row["question_hash"]:
            raise RequestError("DRAFT_CHANGED 当前草稿与本轮请求不一致。")
        token = secrets.token_hex(16)
        db.execute(
            """UPDATE requests SET state = 'claimed', claim_token = ?, claim_tab = ?, updated = ?
               WHERE id = ?""",
            (token, tab_id, now, request_id),
        )
        return receipt(
            read_request(db, request_id), can_click=True, claim_token=token,
            click_before=now + CLAIM_SECONDS, tab_id=tab_id,
        )


def finish(
    request_id: str,
    observed_url: str | None = None,
    turn_marker: str | None = None,
    turn_count: int = 0,
    reply_chars: int = 0,
    reply_footer: str | None = None,
    failure: str | None = None,
    claim_token: str | None = None,
) -> RequestReceipt:
    """记录完整回读或失败。已经消费提交许可的未确认轮仍保留占用。"""
    if failure is None:
        if (
            observed_url is None or type(turn_count) is not int or turn_count != 1
            or type(reply_chars) is not int or reply_chars <= 0 or turn_marker != marker(request_id)
        ):
            raise RequestError("REPLY_UNVERIFIED 完整答复凭据不足。")
    elif not isinstance(failure, str) or not re.fullmatch(r"[A-Z_]{1,48}", failure):
        raise RequestError("FAILURE_CODE_INVALID 需要结构化失败原因。")

    with transaction(project=is_project_request(request_id)) as db:
        row = read_request(db, request_id)
        state = row["state"]
        now = time.time()
        owns_claim = claim_token is not None and claim_token == row["claim_token"]
        if failure is None:
            verify_observed_url(observed_url, row["notebook_url"])
            if state not in ("dispatching", "unconfirmed", "completed"):
                raise RequestError("REQUEST_NOT_SENT 这轮尚未发出或已经放弃。")
            if row["reply_footer"] and reply_footer != row["reply_footer"]:
                raise RequestError("REPLY_UNVERIFIED 回读尾标与本轮不一致。")
            db.execute(
                """UPDATE requests SET state = 'completed', failure = NULL, reply_chars = ?,
                   claim_token = NULL, claim_tab = NULL, updated = ? WHERE id = ?""",
                (reply_chars, now, request_id),
            )
        elif (state == "prepared" and claim_token is None) or (state == "claimed" and owns_claim):
            db.execute(
                """UPDATE requests SET state = 'failed_before_submit', failure = ?,
                   claim_token = NULL, claim_tab = NULL, updated = ? WHERE id = ?""",
                (failure, now, request_id),
            )
        elif state == "dispatching" and owns_claim:
            db.execute(
                """UPDATE requests SET state = 'unconfirmed', failure = ?, updated = ?
                   WHERE id = ?""",
                (failure, now, request_id),
            )
        return receipt(read_request(db, request_id))


def abandon(
    request_id: str, observed_url: str, confirmation: str,
    turn_count: int, generating: bool, draft_state: Literal["empty", "retained", "cleared"],
) -> RequestReceipt:
    """经用户明确指定编号且确认页面空闲后，结束未确认的请求。保留该编号的防重发记录。"""
    if confirmation != request_id:
        raise RequestError("ABANDON_CONFIRMATION_REQUIRED 放弃需要用户明确指定本轮编号。")
    if (
        type(turn_count) is not int or turn_count != 0 or generating is not False
        or draft_state not in ("empty", "retained", "cleared")
    ):
        raise RequestError("ABANDON_UNVERIFIED 需先核对未生成、无本轮问题及草稿处置情况。")
    with transaction(project=is_project_request(request_id)) as db:
        row = read_request(db, request_id)
        verify_observed_url(observed_url, row["notebook_url"])
        if row["state"] != "unconfirmed":
            raise RequestError("ABANDON_STATE_INVALID 只有未确认轮可以放弃。")
        now = time.time()
        until = abandon_after(row)
        if until is not None and now < until:
            raise RequestError("ABANDON_TOO_EARLY 等本轮最后一次点击的许可窗口结束再处理。")
        db.execute(
            """UPDATE requests SET state = 'abandoned', claim_token = NULL, claim_tab = NULL,
               updated = ? WHERE id = ?""",
            (now, request_id),
        )
        return receipt(read_request(db, request_id))


def cli() -> None:
    operations = {
        "route": route,
        "prepare": prepare,
        "claim": claim,
        "finish": finish,
        "status": status,
        "abandon": abandon,
    }
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=operations, help="Read operation arguments as JSON from stdin")
    args = parser.parse_args()
    try:
        arguments = json.load(sys.stdin)
        if not isinstance(arguments, dict):
            raise RequestError("INPUT_INVALID 需要 JSON 对象。")
        receipt = operations[args.operation](**arguments)
    except RequestError as exc:
        sys.exit(str(exc))
    except (TypeError, ValueError) as exc:
        sys.exit(f"INPUT_INVALID {exc}")
    print(json.dumps({key: value for key, value in asdict(receipt).items() if value is not None}, ensure_ascii=False))


if __name__ == "__main__":
    cli()
