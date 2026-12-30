"""Serve H3 Deck in the current Hermes profile."""

import asyncio
import json
import re
import time
from typing import Any, Literal

from contextlib import closing
from pathlib import Path
import sqlite3
from urllib.parse import urlsplit
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class ProjectChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str = Field(min_length=1, max_length=4096)
    name: str | None = Field(default=None, max_length=100)
    url: str | None = Field(default=None, max_length=2048)
    objective: str | None = Field(default=None, max_length=1200)
    next_step: str | None = Field(default=None, max_length=1200)
    parent_key: str | None = Field(default=None, min_length=1, max_length=4096)
    x: float | None = Field(default=None, ge=-10_000_000, le=10_000_000)
    y: float | None = Field(default=None, ge=-10_000_000, le=10_000_000)

    @field_validator("key", "parent_key")
    @classmethod
    def validate_key(cls, key: str | None) -> str | None:
        if key is not None and ("\x00" in key or not (
                key == "unassigned" or key.startswith(("root:", "custom:")) and len(key.split(":", 1)[1]))):
            raise ValueError("Invalid project key")
        return key

    @field_validator("url")
    @classmethod
    def validate_url(cls, url: str | None) -> str | None:
        if url:
            parts = urlsplit(url)
            if (
                parts.scheme not in {"https", "http"}
                or not parts.hostname
                or parts.username is not None
                or parts.password is not None
                or "\\" in url
                or any(ord(character) <= 32 for character in url)
            ):
                raise ValueError("Use an HTTP or HTTPS URL without credentials")
        return url or None

    @model_validator(mode="after")
    def validate_position(self):
        if ("x" in self.model_fields_set) != ("y" in self.model_fields_set):
            raise ValueError("Provide both coordinates")
        if (self.x is None) != (self.y is None):
            raise ValueError("Both coordinates must be set or cleared together")
        if self.key == self.parent_key:
            raise ValueError("A project cannot be its own parent")
        return self


class MainModelChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    scope: Literal["main"]
    provider: str = Field(min_length=1, max_length=120)
    model: str = Field(min_length=1, max_length=300)


class SidebarChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    request_id: str = Field(min_length=1, max_length=100)
    expected_revision: int = Field(ge=0)
    expected_generation: int | None = Field(default=None, ge=0)
    title: str | None = Field(default=None, max_length=300)
    archived: bool | None = None
    pinned: bool | None = None
    unread: bool | None = None


class CanvasChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    initial: dict[str, Any] = Field(default_factory=dict, max_length=4000)
    modifs: dict[str, list[Any]] = Field(default_factory=dict, max_length=4000)

    @model_validator(mode="after")
    def validate_changes(self):
        for key, change in self.modifs.items():
            if (not key or len(key) > 4500 or len(change) not in (1, 2, 3)
                    or not isinstance(change[0], str) or not 0 < len(change[0]) <= 100):
                raise ValueError("Invalid canvas change")
            if len(change) == 3 and any(not isinstance(value, list) or len(value) > 1 for value in change[1:]):
                raise ValueError("Invalid canvas change")
        if len(self.model_dump_json().encode("utf-8")) > 750_000:
            raise ValueError("Canvas changes are too large")
        return self


def open_projects(data_dir: Path) -> sqlite3.Connection:
    data_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
    connection = sqlite3.connect(data_dir / "projects.sqlite3", timeout=5)
    connection.row_factory = sqlite3.Row
    try:
        with connection:
            connection.execute("BEGIN IMMEDIATE")
            connection.execute(
                "CREATE TABLE IF NOT EXISTS projects ("
                "key TEXT PRIMARY KEY, name TEXT, url TEXT, x REAL, y REAL, objective TEXT, next_step TEXT, parent_key TEXT)"
            )
            existing = {row["name"] for row in connection.execute("PRAGMA table_info(projects)")}
            for field in ("objective", "next_step", "parent_key"):
                if field not in existing:
                    connection.execute(f"ALTER TABLE projects ADD COLUMN {field} TEXT")
            connection.execute(
                "CREATE TABLE IF NOT EXISTS canvas (id INTEGER PRIMARY KEY CHECK (id = 1), layout TEXT NOT NULL)"
            )
            connection.execute("CREATE TABLE IF NOT EXISTS canvas_gestures (id TEXT PRIMARY KEY, seq INTEGER)")
    except Exception:
        connection.close()
        raise
    return connection


class ProjectBackend:
    def build_router(self, services) -> APIRouter:
        from hermes_cli.web_routers.analytics import get_usage_analytics
        from hermes_cli.web_routers.chat_workspaces import get_chat_workspaces
        from hermes_cli.web_models import ModelAssignment, SessionRename
        from hermes_cli.web_routers.models import get_model_info, get_model_options, set_model_assignment
        from hermes_cli.web_routers.sessions import (
            get_session_detail, get_session_messages, get_session_mutation_snapshot, get_sessions,
            rename_session_endpoint, search_sessions,
        )
        from hermes_cli.web_server import _require_token

        routes = APIRouter(dependencies=[Depends(_require_token)])

        def project_db():
            return closing(open_projects(services.services.data_dir))

        @routes.get("/projects")
        def list_projects():
            with project_db() as connection:
                return {"projects": [dict(row) for row in connection.execute("SELECT * FROM projects")]}

        @routes.patch("/projects")
        def change_project(change: ProjectChange):
            values = change.model_dump(exclude_unset=True, exclude={"key"})
            if not values:
                raise HTTPException(422, "Provide a project change")
            for field in ("name", "objective", "next_step"):
                if values.get(field) is not None:
                    values[field] = values[field].strip() or None
            columns = tuple(values)  # Only the typed ProjectChange fields are allowed.
            placeholders = ", ".join("?" for _ in columns)
            assignments = ", ".join(f"{field}=excluded.{field}" for field in columns)
            fields = ", ".join(columns)
            with project_db() as connection, connection:
                if change.parent_key:
                    connection.execute("BEGIN IMMEDIATE")
                    cycle = connection.execute(
                        "WITH RECURSIVE ancestors(key) AS (SELECT ? UNION "
                        "SELECT p.parent_key FROM projects p JOIN ancestors a ON a.key=p.key "
                        "WHERE p.parent_key IS NOT NULL) SELECT 1 FROM ancestors WHERE key=?",
                        (change.parent_key, change.key),
                    ).fetchone()
                    if cycle:
                        raise HTTPException(422, "Project links cannot form a cycle")
                connection.execute(
                    f"INSERT INTO projects (key, {fields}) VALUES (?, {placeholders}) "
                    f"ON CONFLICT(key) DO UPDATE SET {assignments}",
                    (change.key, *values.values()),
                )
                row = connection.execute("SELECT * FROM projects WHERE key=?", (change.key,)).fetchone()
                return dict(row)

        @routes.get("/canvas")
        def get_canvas():
            with project_db() as connection:
                row = connection.execute("SELECT layout FROM canvas WHERE id = 1").fetchone()
            return {"tri": json.loads(row["layout"]) if row else None}

        @routes.patch("/canvas")
        def patch_canvas(change: CanvasChange):
            with project_db() as connection, connection:
                connection.execute("BEGIN IMMEDIATE")
                row = connection.execute("SELECT layout FROM canvas WHERE id = 1").fetchone()
                layout = json.loads(row["layout"]) if row else change.initial
                changes = {}
                for key, (gesture, *value) in change.modifs.items():
                    changes.setdefault(gesture, []).append((key, value))
                for gesture, batch in changes.items():
                    if any(len(value) == 2 and ([layout[key]] if key in layout else []) not in value
                           for key, value in batch):
                        continue
                    inserted = connection.execute(
                        "INSERT OR IGNORE INTO canvas_gestures VALUES "
                        "(?, (SELECT COALESCE(MAX(seq), 0) + 1 FROM canvas_gestures))", (gesture,),
                    ).rowcount
                    if not inserted:
                        continue
                    for key, value in batch:
                        updated = value[0] if len(value) == 2 else value
                        if updated:
                            layout[key] = updated[0]
                        else:
                            layout.pop(key, None)
                connection.execute("DELETE FROM canvas_gestures WHERE seq < "
                                   "(SELECT MAX(seq) - 4000 FROM canvas_gestures)")
                serialized = json.dumps(layout, ensure_ascii=False, allow_nan=False)
                if len(serialized.encode("utf-8")) > 750_000 or len(layout) > 4000:
                    raise HTTPException(422, "Canvas layout is too large")
                connection.execute(
                    "INSERT INTO canvas (id, layout) VALUES (1, ?) "
                    "ON CONFLICT(id) DO UPDATE SET layout = excluded.layout",
                    (serialized,),
                )
            return {"tri": layout}

        @routes.get("/usage")
        async def get_usage(days: int = Query(30, ge=1, le=365)):
            from starlette.concurrency import run_in_threadpool

            report = await get_usage_analytics(days=days)
            breakdown = await run_in_threadpool(project_usage, days)
            if breakdown is not None:
                report.update(breakdown)
            return report

        # The Desktop SDK's REST helper is limited to this plugin's namespace.
        # Hermes has already scoped the request to its authenticated profile.
        @routes.get("/sessions")
        def list_sessions(request: Request, limit: int = Query(100, ge=1, le=100), offset: int = Query(0, ge=0),
                          archived: Literal["exclude", "only", "include"] = "exclude"):
            return get_sessions(request, limit=limit, offset=offset, order="recent", archived=archived)

        @routes.get("/sessions/search")
        async def search(q: str = Query("", max_length=1000), limit: int = Query(50, ge=1, le=100)):
            return await search_sessions(q=q, limit=limit)

        @routes.get("/sessions/{session_id}")
        async def session_detail(session_id: str):
            session = await get_session_detail(session_id)
            fields = ("id", "title", "cwd", "git_repo_root", "workspace_path", "preview", "model",
                      "last_active", "started_at", "pinned", "archived", "unread")
            return {field: session[field] for field in fields if field in session}

        @routes.get("/sessions/{session_id}/messages")
        async def transcript(session_id: str, limit: int = Query(80, ge=1, le=100),
                             offset: int = Query(0, ge=0), before_cursor: str | None = None):
            return await get_session_messages(session_id, limit=limit, offset=offset, order="latest",
                                              include_compacted=False, inline_images=False,
                                              before_cursor=before_cursor)

        @routes.get("/sessions/{session_id}/mutation-snapshot")
        async def session_snapshot(session_id: str, request: Request):
            return await get_session_mutation_snapshot(session_id, request)

        @routes.patch("/sessions/{session_id}")
        async def change_session(session_id: str, body: SidebarChange, request: Request):
            return await rename_session_endpoint(session_id, SessionRename(**body.model_dump()), request)

        @routes.get("/model/info")
        def model_info():
            return get_model_info()

        @routes.get("/model/options")
        async def model_options(picker_usage: bool = False):
            return await get_model_options(picker_usage=picker_usage)

        @routes.post("/model/set")
        async def change_model(body: MainModelChange):
            return await set_model_assignment(ModelAssignment(**body.model_dump()))

        @routes.get("/workspaces")
        async def workspaces():
            return await get_chat_workspaces()

        mount_chat_routes(routes, project_db)
        mount_idea_routes(routes, project_db)
        mount_voice_routes(routes)
        mount_task_routes(routes)
        mount_doctor_routes(routes, services)
        return routes


dashboard_backend = ProjectBackend()


class TaskFields(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=160)
    schedule: str = Field(min_length=1, max_length=200)
    prompt: str = Field(min_length=1, max_length=32_000)
    workdir: str | None = Field(default=None, max_length=4096)
    request_id: UUID | None = None

    @field_validator("name", "schedule", "prompt")
    @classmethod
    def required_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Fill in all required fields.")
        return value


def mount_task_routes(routes):
    from hermes_cli.profiles import get_active_profile_name
    from hermes_cli.web_models import CronJobCreate, CronJobUpdate
    from hermes_cli.web_routers import cron
    from hermes_cli.web_routers.status import get_status
    from hermes_cli.web_server_cron import _call_cron_for_profile, _cron_profile_home
    from hermes_constants import get_hermes_home

    def profile():
        selected, home = _cron_profile_home(get_active_profile_name())
        if home.resolve() != get_hermes_home().resolve():
            raise HTTPException(409, "Hermes could not confirm the profile for this request.")
        return selected

    async def owned_job(job_id: str, selected: str):
        job = await cron._run_cron_dashboard_io(_call_cron_for_profile, selected, "get_job", job_id)
        if not job or job.get("id") != job_id:
            raise HTTPException(404, "Task not found in this profile.")
        return job

    @routes.get("/health")
    async def health(request: Request):
        status = await get_status(profile(), request)
        return {"gateway_running": status.get("gateway_running"),
                "gateway_state": status.get("gateway_state"), "version": status.get("version"),
                "platforms": {key: value.get("state") for key, value in (status.get("gateway_platforms") or {}).items()
                              if isinstance(value, dict) and isinstance(value.get("state"), str)}}

    @routes.get("/tasks")
    async def list_tasks():
        return await cron.list_cron_jobs(profile())

    @routes.post("/tasks")
    async def create_task(fields: TaskFields):
        body = CronJobCreate(**fields.model_dump(exclude={"request_id"}), paused=True)
        selected = profile()
        if fields.request_id is not None:
            return await cron.create_paused_cron_job(fields.request_id, body, selected)
        return await cron.create_cron_job(body, selected)

    @routes.put("/tasks/{job_id}")
    async def edit_task(job_id: str, fields: TaskFields):
        selected = profile()
        await owned_job(job_id, selected)
        updates = fields.model_dump(exclude_unset=True, exclude={"request_id"})
        return await cron.update_cron_job(job_id, CronJobUpdate(updates=updates), selected)

    @routes.get("/tasks/{job_id}/runs")
    async def task_runs(job_id: str):
        selected = profile()
        await owned_job(job_id, selected)
        return await cron.list_cron_job_runs(job_id, selected, 50)

    @routes.post("/tasks/{job_id}/{operation}")
    async def task_operation(job_id: str, operation: Literal["pause", "resume", "trigger"], request: Request):
        selected = profile()
        job = await owned_job(job_id, selected)
        if operation == "pause":
            return await cron.pause_cron_job(job_id, selected)
        if operation == "resume":
            return await cron.resume_cron_job(job_id, selected)
        if job.get("state") == "paused" or job.get("enabled") is False:
            raise HTTPException(409, "Resume scheduling before running this task.")
        return await cron.trigger_cron_job(job_id, selected, request)


class IdeaCard(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=8192)
    work: str = Field(default="", max_length=8192)
    angle: str = Field(default="", max_length=40)
    project: str = Field(default="", max_length=4096)
    name: str = Field(min_length=1, max_length=300)
    source: str = Field(min_length=1, max_length=300)
    subject: str = Field(min_length=1, max_length=1400)
    title: str = Field(min_length=1, max_length=300)
    description: str = Field(min_length=1, max_length=500)
    session: str | None = Field(default=None, max_length=120)


class IdeaChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: Literal["refresh", "feedback", "reserve", "finish"]
    card: IdeaCard | None = None
    decision: Literal["", "selected", "dismissed"] = ""
    feedback: str = Field(default="", max_length=3000)
    token: str = Field(default="", pattern=r"^(?:[a-f0-9]{32})?$")
    session: str = Field(default="", pattern=r"^[A-Za-z0-9:_-]{0,120}$")
    count: int = Field(default=0, ge=0, le=12)


def idea_tickets():
    """Read only open tickets assigned to the profile serving this request."""
    from hermes_cli import kanban_db
    from hermes_cli.profiles import current_profile_name

    profile = current_profile_name()
    if not profile or profile == "custom":
        return []
    board = kanban_db.get_current_board()
    path = kanban_db.kanban_db_path(board)
    if not path.is_file() or kanban_db.read_board_metadata(board).get("archived"):
        return []
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True, timeout=2)) as conn:
        conn.row_factory = sqlite3.Row
        tickets = [
            ticket
            for status in ("ready", "todo", "blocked")
            for ticket in kanban_db.list_tasks(conn, assignee=profile, status=status, limit=12)
        ]
    return [
        {"id": ticket.id, "board": board, "title": ticket.title, "body": ticket.body,
         "directory": ticket.workspace_path, "session": ticket.session_id, "project": ticket.project_id,
         "status": ticket.status}
        for ticket in tickets
    ]


def idea_tables(connection):
    connection.execute(
        "CREATE TABLE IF NOT EXISTS idea_decisions ("
        "id TEXT PRIMARY KEY, card TEXT NOT NULL, decision TEXT NOT NULL DEFAULT '', "
        "feedback TEXT NOT NULL DEFAULT '', token TEXT, session TEXT, updated INTEGER NOT NULL)"
    )
    connection.execute(
        "CREATE TABLE IF NOT EXISTS idea_refreshes ("
        "seq INTEGER PRIMARY KEY, count INTEGER NOT NULL, date INTEGER NOT NULL)"
    )
    connection.execute(
        "CREATE TABLE IF NOT EXISTS idea_round_state ("
        "id INTEGER PRIMARY KEY CHECK (id=1), preferences TEXT NOT NULL)"
    )


def idea_entry(row, *, receipt=False):
    entry = {
        "card": json.loads(row["card"]), "decision": row["decision"], "feedback": row["feedback"],
        "session": row["session"], "pending": bool(row["token"] and not row["session"]),
        "updated": row["updated"],
    }
    if receipt and entry["pending"]:
        entry["receipt"] = row["token"]
    return entry


def mount_idea_routes(routes, project_db):
    from time import time

    @routes.get("/ideas")
    def ideas():
        with project_db() as connection, connection:
            idea_tables(connection)
            rows = connection.execute("SELECT * FROM idea_decisions ORDER BY updated DESC LIMIT 250")
            decisions = [idea_entry(row, receipt=True) for row in rows]
            refreshes = [dict(row) for row in connection.execute(
                "SELECT seq, count, date FROM idea_refreshes ORDER BY seq DESC LIMIT 20"
            )]
            round_state = connection.execute(
                "SELECT preferences FROM idea_round_state WHERE id=1"
            ).fetchone()
        try:
            tickets = idea_tickets()
        except (ImportError, AttributeError, OSError, sqlite3.Error, ValueError):
            tickets = None
        return {"decisions": decisions, "refreshes": refreshes, "tickets": tickets,
                "preferences": json.loads(round_state["preferences"]) if round_state else []}

    @routes.post("/ideas")
    def change_idea(change: IdeaChange):
        now = int(time())
        with project_db() as connection, connection:
            connection.execute("BEGIN IMMEDIATE")
            idea_tables(connection)
            if change.action == "refresh":
                recorded = connection.execute(
                    "INSERT INTO idea_refreshes(count, date) VALUES (?, ?)", (change.count, now)
                )
                connection.execute(
                    "DELETE FROM idea_refreshes WHERE seq < (SELECT MAX(seq) - 19 FROM idea_refreshes)"
                )
                preferences = []
                for row in connection.execute(
                    "SELECT card, decision, feedback FROM idea_decisions "
                    "WHERE decision != '' OR feedback != '' ORDER BY updated DESC LIMIT 150"
                ):
                    card = json.loads(row["card"])
                    preferences.append({"id": card["id"], "work": card.get("work"), "angle": card.get("angle"),
                                        "decision": row["decision"], "feedback": row["feedback"]})
                connection.execute(
                    "INSERT INTO idea_round_state(id, preferences) VALUES (1, ?) "
                    "ON CONFLICT(id) DO UPDATE SET preferences=excluded.preferences",
                    (json.dumps(preferences, ensure_ascii=False),),
                )
                return {"seq": recorded.lastrowid, "count": change.count, "date": now,
                        "preferences": preferences}
            if change.card is None:
                raise HTTPException(422, "Provide an idea")
            card = change.card
            serialized = card.model_dump_json()
            if change.action == "feedback":
                connection.execute(
                    "INSERT INTO idea_decisions(id, card, decision, feedback, updated) VALUES (?, ?, ?, ?, ?) "
                    "ON CONFLICT(id) DO UPDATE SET decision=excluded.decision, feedback=excluded.feedback, "
                    "updated=excluded.updated",
                    (card.id, serialized, change.decision, change.feedback.strip(), now),
                )
            elif change.action == "reserve":
                if not change.token:
                    raise HTTPException(422, "Provide a launch token")
                reserved = bool(connection.execute(
                    "INSERT INTO idea_decisions(id, card, token, decision, updated) VALUES (?, ?, ?, 'selected', ?) "
                    "ON CONFLICT(id) DO UPDATE SET token=excluded.token, decision='selected', updated=excluded.updated "
                    "WHERE (token IS NULL OR token=excluded.token) AND session IS NULL",
                    (card.id, serialized, change.token, now),
                ).rowcount)
                row = connection.execute("SELECT * FROM idea_decisions WHERE id=?", (card.id,)).fetchone()
                return {"reserved": reserved, "entry": idea_entry(row)}
            elif change.action == "finish":
                if not change.token or not change.session or not connection.execute(
                    "UPDATE idea_decisions SET session=?, updated=? WHERE id=? AND token=? "
                    "AND (session IS NULL OR session=?)",
                    (change.session, now, card.id, change.token, change.session),
                ).rowcount:
                    raise HTTPException(409, "Launch cannot be confirmed")
            row = connection.execute("SELECT * FROM idea_decisions WHERE id=?", (card.id,)).fetchone()
            return {"entry": idea_entry(row)}


def mount_chat_routes(routes, project_db):
    """Keep QG draft revisions and original attachment bytes inside the current profile."""
    import base64
    import binascii
    import hashlib
    import re
    import time

    block_size = 1024 * 1024
    max_size = 20 * block_size
    mime_re = re.compile(r"(?:image/(?:jpeg|png|webp|gif|avif|bmp|tiff|heic|heif)"
                         r"|application/(?:octet-stream|pdf)|text/plain)")
    digest_re = re.compile(r"(?:blocs:)?[a-f0-9]{64}")
    draft_key_re = re.compile(r"[A-Za-z0-9_.!~*()'%:/-]{1,4600}")

    def fail(status, message):
        raise HTTPException(status_code=status, detail=message)

    def setup(db):
        db.execute("CREATE TABLE IF NOT EXISTS chat_drafts ("
                   "rev INTEGER PRIMARY KEY AUTOINCREMENT, cle TEXT UNIQUE NOT NULL, "
                   "texte TEXT NOT NULL, cite TEXT NOT NULL, photos TEXT NOT NULL)")
        db.execute("CREATE TABLE IF NOT EXISTS chat_media ("
                   "id TEXT PRIMARY KEY, mime TEXT NOT NULL, size INTEGER NOT NULL, received INTEGER NOT NULL, "
                   "touched INTEGER NOT NULL)")
        db.execute("CREATE TABLE IF NOT EXISTS chat_media_blocks ("
                   "id TEXT NOT NULL, offset INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (id, offset))")
        db.execute("CREATE TABLE IF NOT EXISTS chat_media_messages ("
                   "session TEXT NOT NULL, row_id INTEGER NOT NULL, attachments TEXT NOT NULL, "
                   "PRIMARY KEY (session, row_id))")

    def media_metadata(value):
        if not isinstance(value, dict):
            fail(400, "Invalid attachment.")
        fingerprint, mime, size = (value.get(key) for key in ("empreinte", "mime", "taille"))
        name = value.get("nom")
        if (name is not None and (not isinstance(name, str) or len(name) > 255
                or re.search(r"[\ud800-\udfff]", name))):
            fail(400, "Invalid attachment name.")
        if (not isinstance(fingerprint, str) or not digest_re.fullmatch(fingerprint)
                or not isinstance(mime, str) or not mime_re.fullmatch(mime)
                or type(size) is not int or not 0 < size <= max_size
                or fingerprint.startswith("blocs:") != (size > block_size)):
            fail(400, "Invalid attachment format or size (20 MiB maximum).")
        media_id = "qg-" + hashlib.sha256(f"{fingerprint}:{size}:{mime}".encode()).hexdigest()
        return media_id, fingerprint, mime, size

    def read_block(db, media_id, offset):
        if (not isinstance(media_id, str) or not re.fullmatch(r"qg-[a-f0-9]{64}", media_id)
                or type(offset) is not int or offset < 0 or offset % block_size):
            fail(400, "Invalid attachment block.")
        media = db.execute("SELECT mime, size FROM chat_media WHERE id=? AND received=size",
                           (media_id,)).fetchone()
        if not media:
            fail(404, "Attachment not found.")
        row = db.execute("SELECT data FROM chat_media_blocks WHERE id=? AND offset=?",
                         (media_id, offset)).fetchone()
        if not row:
            fail(404, "Attachment block not found.")
        return {"data": base64.b64encode(row["data"]).decode("ascii"),
                "taille": media["size"], "mime": media["mime"]}

    def transfer(db, value):
        media_id, digest, mime, size = media_metadata(value)
        offset = value.get("octet")
        if type(offset) is not int or not 0 <= offset < size or offset % block_size:
            fail(400, "Invalid block offset.")
        if "data" not in value:
            return read_block(db, media_id, offset)
        data = value["data"]
        if not isinstance(data, str) or len(data) > 4 * ((block_size + 2) // 3):
            fail(400, "Block is too large.")
        try:
            decoded = base64.b64decode(data, validate=True)
        except (ValueError, binascii.Error):
            fail(400, "Unreadable block.")
        if (decoded and len(decoded) != min(block_size, size - offset)) or (not decoded and offset):
            fail(400, "Invalid block size.")
        now = int(time.time())
        db.execute("INSERT OR IGNORE INTO chat_media VALUES(?, ?, ?, 0, ?)", (media_id, mime, size, now))
        received = db.execute("SELECT received FROM chat_media WHERE id=?", (media_id,)).fetchone()[0]
        if decoded and offset == received:
            db.execute("INSERT INTO chat_media_blocks VALUES(?, ?, ?)", (media_id, offset, decoded))
            received += len(decoded)
            if received == size:
                checksum = hashlib.sha256()
                for row in db.execute("SELECT data FROM chat_media_blocks WHERE id=? ORDER BY offset", (media_id,)):
                    checksum.update(hashlib.sha256(row[0]).digest() if size > block_size else row[0])
                if checksum.hexdigest() != digest.removeprefix("blocs:"):
                    db.execute("DELETE FROM chat_media_blocks WHERE id=?", (media_id,))
                    db.execute("DELETE FROM chat_media WHERE id=?", (media_id,))
                    # Commit the discard before raising, so the same upload can start again.
                    db.commit()
                    fail(400, "The attachment did not pass its integrity check.")
        db.execute("UPDATE chat_media SET received=?, touched=? WHERE id=?", (received, now, media_id))
        return {"octet": received, **({"photo": media_id} if received == size else {})}

    def draft(row):
        return {**dict(row), "photos": json.loads(row["photos"])}

    @routes.post("/chat-drafts")
    def chat_drafts(body: dict[str, Any]):
        with project_db() as db, db:
            db.execute("BEGIN IMMEDIATE")
            setup(db)
            if "photo" in body:
                return transfer(db, body["photo"])
            cursor, change = body.get("depuis", 0), body.get("modif")
            if type(cursor) is not int or not 0 <= cursor < 2**63:
                fail(400, "Invalid revision.")
            current = None
            if change is not None:
                if not isinstance(change, dict):
                    fail(400, "Invalid draft.")
                key, base, text = (change.get(field) for field in ("cle", "base", "texte"))
                cite, files = change.get("cite", ""), change.get("photos", [])
                if (not isinstance(key, str) or not draft_key_re.fullmatch(key)
                        or key in {"dates", "__proto__", "constructor", "prototype"}
                        or type(base) is not int or not 0 <= base < 2**63
                        or not isinstance(text, str) or len(text) > 30_000
                        or not isinstance(cite, str) or len(cite) > 410
                        or re.search(r"[\ud800-\udfff]", text + cite)
                        or not isinstance(files, list) or len(files) > 16):
                    fail(400, "Invalid draft.")
                row = db.execute("SELECT * FROM chat_drafts WHERE cle=?", (key,)).fetchone()
                current = draft(row) if row else {"cle": key, "texte": "", "cite": "", "photos": [], "rev": 0}
                if current["rev"] == base and [text, cite, files] != [current[k] for k in ("texte", "cite", "photos")]:
                    for file in files:
                        media_id, _, _, _ = media_metadata(file)
                        if not db.execute("SELECT 1 FROM chat_media WHERE id=? AND received=size", (media_id,)).fetchone():
                            fail(409, "Upload the attachment again.")
                    revision = db.execute("INSERT OR REPLACE INTO chat_drafts (cle, texte, cite, photos) "
                                          "VALUES (?, ?, ?, ?)", (key, text, cite, json.dumps(files))).lastrowid
                    current = {"cle": key, "texte": text, "cite": cite, "photos": files, "rev": revision}
            rows = db.execute("SELECT * FROM chat_drafts WHERE rev>? ORDER BY rev LIMIT 101", (cursor,)).fetchall()
            return {"lignes": [draft(row) for row in rows[:100]], "actuel": current, "suite": len(rows) > 100}

    @routes.post("/chat-media")
    def chat_media(body: dict[str, Any]):
        with project_db() as db, db:
            db.execute("BEGIN IMMEDIATE")
            setup(db)
            return read_block(db, body.get("id"), body.get("octet"))

    @routes.post("/chat-media-messages")
    def chat_media_messages(body: dict[str, Any]):
        session = body.get("session")
        if not isinstance(session, str) or not re.fullmatch(r"[A-Za-z0-9_:-]{1,160}", session):
            fail(400, "Invalid conversation.")
        with project_db() as db, db:
            db.execute("BEGIN IMMEDIATE")
            setup(db)
            if "attachments" in body:
                row_id, attachments = body.get("row_id"), body["attachments"]
                if (type(row_id) is not int or not 0 < row_id < 2**63
                        or not isinstance(attachments, list) or not 0 < len(attachments) <= 16):
                    fail(400, "Invalid message.")
                for attachment in attachments:
                    if (not isinstance(attachment, dict) or set(attachment) != {"id", "name", "mime"}
                            or not isinstance(attachment["name"], str) or len(attachment["name"]) > 255):
                        fail(400, "Invalid attachment.")
                    meta = read_block(db, attachment["id"], 0)
                    if meta["mime"] != attachment["mime"]:
                        fail(400, "Invalid attachment type.")
                db.execute("INSERT OR IGNORE INTO chat_media_messages VALUES (?, ?, ?)",
                           (session, row_id, json.dumps(attachments)))
                return {"ok": True}
            row_ids = body.get("row_ids")
            if (not isinstance(row_ids, list) or len(row_ids) > 100
                    or any(type(row_id) is not int or not 0 < row_id < 2**63 for row_id in row_ids)):
                fail(400, "Invalid messages.")
            placeholders = ",".join("?" for _ in row_ids)
            rows = db.execute(f"SELECT row_id, attachments FROM chat_media_messages WHERE session=? "
                              f"AND row_id IN ({placeholders})", (session, *row_ids)).fetchall()
            return {"messages": {str(row["row_id"]): json.loads(row["attachments"]) for row in rows}}


DOCTOR_VERSION = 1
DOCTOR_TIMEOUT = 12
DOCTOR_LEASE = 45


class DoctorStart(BaseModel):
    model_config = ConfigDict(extra="forbid")


class DoctorCheck(BaseModel):
    id: Literal["storage", "voice", "speech", "model"]
    state: Literal["ok", "repaired", "warning", "error", "pending"]
    label: str
    detail: str


class DoctorReport(BaseModel):
    state: Literal["pending", "running", "blocked", "complete"]
    checks: list[DoctorCheck] = Field(max_length=4)
    model: str | None = Field(default=None, max_length=160)
    diagnosis: str | None = Field(default=None, max_length=240)


class DoctorAdvice(BaseModel):
    model_config = ConfigDict(extra="forbid")
    priority: Literal["ready", "voice", "speech"]


def doctor_project_storage(data_dir: Path, *, initialize: bool) -> DoctorCheck:
    path = data_dir / "projects.sqlite3"
    label = "H3 Deck data"

    def verify():
        with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=2)) as db:
            db.execute("SELECT key, name, url, x, y, objective, next_step, parent_key FROM projects LIMIT 0")
            db.execute("SELECT id, layout FROM canvas LIMIT 0")
            db.execute("SELECT id, seq FROM canvas_gestures LIMIT 0")

    try:
        verify()
    except (OSError, sqlite3.Error):
        if not initialize:
            return DoctorCheck(id="storage", state="pending", label=label,
                               detail="H3 Deck will check its local tables and prepare them if needed.")
        try:
            with closing(open_projects(data_dir)):
                verify()
        except (OSError, sqlite3.Error):
            return DoctorCheck(id="storage", state="error", label=label,
                               detail="Could not repair the local tables. Check the Hermes logs.")
        return DoctorCheck(id="storage", state="repaired", label=label,
                           detail="Project and canvas tables are ready.")
    return DoctorCheck(id="storage", state="ok", label=label, detail="Projects and canvas are available.")


def doctor_voice(profile) -> DoctorCheck:
    label = "Dictation"
    try:
        speech = profile.media.settings()
        if not speech.transcription_enabled:
            detail = "Dictation is disabled in Hermes."
        elif speech.transcription_provider in {"", "none"}:
            detail = "Hermes reports no available dictation engine."
        else:
            return DoctorCheck(id="voice", state="ok", label=label,
                               detail="A dictation engine is available in Hermes.")
    except Exception:
        detail = "Dictation settings are unavailable."
    return DoctorCheck(id="voice", state="warning", label=label, detail=detail)


def voice_speech_limit() -> int | None:
    from tools import tts_tool
    from tools.tool_backend_helpers import read_selection

    if read_selection("tts") is None:
        return None
    settings = tts_tool._load_tts_config()
    provider = tts_tool._get_provider(settings)
    available = tts_tool._BUILTIN_REQUIREMENTS.get(provider)
    command = tts_tool._resolve_command_provider_config(provider, settings)
    if command is None and (available is None or not available()):
        return None
    return tts_tool._resolve_max_text_length(provider, settings)


def doctor_speech() -> DoctorCheck:
    try:
        available = voice_speech_limit() is not None
    except Exception:
        available = False
    return DoctorCheck(
        id="speech", state="ok" if available else "warning", label="Hermes read aloud",
        detail="A speech engine is configured in Hermes." if available
        else "No available speech engine is configured in Hermes.",
    )


def doctor_model_id(value: Any) -> str | None:
    # Provider replies and locally configured names are never displayed as raw free text.
    if isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:/@+ -]{0,159}", value):
        return value
    return None


def doctor_model(profile) -> tuple[DoctorCheck, str | None]:
    from hermes_cli.auth import get_auth_status
    from hermes_cli.auth_plugin_providers import registry_lookup
    from hermes_cli.config import load_config_readonly
    from hermes_cli.fallback_config import get_fallback_chain
    from hermes_cli.inventory import load_picker_context
    from hermes_cli.runtime_provider_custom import expand_direct_api_alias, named_custom_provider_config_path

    model = None
    detail = "Choose and connect a model in Hermes settings."
    try:
        config = load_config_readonly()
        current = load_picker_context(config=config)
        model = doctor_model_id(current.current_model)
        requested = current.current_provider.strip().lower()
        provider, base_url = expand_direct_api_alias(requested, current.current_base_url)
        provider = profile.models.normalize_provider(provider or requested)
        model_settings = config.get("model")
        model_settings = model_settings if isinstance(model_settings, dict) else {}
        spec = registry_lookup(provider) if provider else None
        fallback_process = any(
            getattr(registry_lookup(profile.models.normalize_provider(entry["provider"])), "auth_type", None)
            == "external_process"
            for entry in get_fallback_chain(config)
        )
        if (getattr(spec, "auth_type", None) == "external_process" or fallback_process
                or str(model_settings.get("openai_runtime") or "").strip().lower() == "codex_app_server"
                or provider == "moa"):
            detail = "H3 Deck Doctor cannot test this runtime directly."
        elif model and model.lower() != "auto" and requested not in {"", "auto"}:
            provider_settings = config.get("providers")
            provider_settings = provider_settings.get(provider) if isinstance(provider_settings, dict) else None
            enabled = not isinstance(provider_settings, dict) or provider_settings.get("enabled") is not False
            endpoint = urlsplit(base_url or "")
            custom = provider == "custom" and endpoint.scheme in {"http", "https"} and endpoint.hostname
            named = named_custom_provider_config_path(requested, config) is not None
            logged_in = custom or named or get_auth_status(provider).get("logged_in")
            if enabled and logged_in:
                return DoctorCheck(id="model", state="pending", label="Hermes model",
                                   detail="The model is configured. Its response still needs to be checked."), model
    except Exception:
        detail = "Hermes could not read the model settings."
    return DoctorCheck(id="model", state="warning", label="Hermes model", detail=detail), model


def doctor_state(data_dir: Path) -> DoctorReport | None:
    path = data_dir / "doctor.sqlite3"
    if not path.exists():
        return None
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=2)) as db:
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='doctor'").fetchone() is None:
            return None
        row = db.execute("SELECT expires, report FROM doctor WHERE version=?", (DOCTOR_VERSION,)).fetchone()
    return doctor_saved_report(row)


def doctor_saved_report(row) -> DoctorReport | None:
    if row is None:
        return None
    expires, payload = row
    report = DoctorReport.model_validate_json(payload)
    # Keep existing test results while updating their display text.
    english = {
        "Données du QG": "H3 Deck data",
        "QG data": "H3 Deck data",
        "QG will check its local tables and prepare them if needed.":
            "H3 Deck will check its local tables and prepare them if needed.",
        "QG Doctor cannot test this runtime directly.": "H3 Deck Doctor cannot test this runtime directly.",
        "Les tables des projets et du canevas ont été préparées.": "Project and canvas tables are ready.",
        "Modèle Hermès": "Hermes model",
        "Le modèle est configuré. Sa réponse reste à vérifier.": "The model is configured. Its response still needs to be checked.",
        "Le test du modèle a été interrompu.": "The model test was interrupted.",
        "Le modèle n’a pas fourni de diagnostic utilisable.": "The model did not return a usable diagnosis.",
        "Hermès a renvoyé un autre identifiant de modèle.": "Hermes returned a different model ID.",
        "Le modèle a répondu au test.": "The model responded to the test.",
        "Tu peux ouvrir une conversation.": "You can open a conversation.",
        "Pour dicter tes messages, règle la transcription dans Hermès.": "To dictate messages, configure transcription in Hermes.",
        "Pour écouter les réponses, règle un moteur de lecture dans Hermès.": "To listen to responses, configure a speech engine in Hermes.",
    }
    for check in report.checks:
        check.label = english.get(check.label, check.label)
        check.detail = english.get(check.detail, check.detail)
    if report.diagnosis is not None:
        report.diagnosis = english.get(report.diagnosis, report.diagnosis)
    if report.state == "running" and expires <= time.time():
        # A restart can interrupt a paid request after it left the machine. Do not send it again.
        return doctor_model_result(report, "The model test was interrupted.", state="error")
    return report


def doctor_model_result(
    report: DoctorReport, detail: str, *, state: Literal["ok", "warning", "error"],
    diagnosis: str | None = None, model: str | None = None,
) -> DoctorReport:
    checks = [check.model_copy(update={"state": state, "detail": detail}) if check.id == "model" else check
              for check in report.checks]
    return DoctorReport(state="complete", checks=checks, model=model or report.model, diagnosis=diagnosis)


def doctor_prepare(profile, storage: DoctorCheck) -> DoctorReport:
    model_check, model = doctor_model(profile)
    state = "pending" if storage.state != "error" and model_check.state == "pending" else "blocked"
    return DoctorReport(state=state, checks=[storage, doctor_voice(profile), doctor_speech(), model_check], model=model)


def doctor_claim(data_dir: Path, report: DoctorReport) -> DoctorReport | None:
    with closing(sqlite3.connect(data_dir / "doctor.sqlite3", timeout=5)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("CREATE TABLE IF NOT EXISTS doctor (version INTEGER PRIMARY KEY, expires REAL, report TEXT NOT NULL)")
        row = db.execute("SELECT expires, report FROM doctor WHERE version=?", (DOCTOR_VERSION,)).fetchone()
        if row is not None:
            return doctor_saved_report(row)
        db.execute("INSERT INTO doctor VALUES (?, ?, ?)",
                   (DOCTOR_VERSION, time.time() + DOCTOR_LEASE, report.model_dump_json()))
    return None


def doctor_save(data_dir: Path, report: DoctorReport) -> None:
    with closing(sqlite3.connect(data_dir / "doctor.sqlite3", timeout=5)) as db, db:
        db.execute("UPDATE doctor SET expires=0, report=? WHERE version=?",
                   (report.model_dump_json(), DOCTOR_VERSION))


async def doctor_diagnose(profile, report: DoctorReport) -> DoctorReport:
    checks = {check.id: check.state for check in report.checks}
    try:
        async with asyncio.timeout(DOCTOR_TIMEOUT):
            completion = await profile.llm.astructured(
                "Choose the next step for the fixed H3 Deck checks. Optional checks marked warning can be "
                "addressed by choosing voice (dictation) or speech (read aloud). Choose ready if both "
                "are ok. Respond only with the schema.",
                [json.dumps(checks, separators=(",", ":"))],
                system="[appelant:hermes-qg-doctor] H3 Deck first-run diagnosis. Only return the requested enum.",
                schema=DoctorAdvice.model_json_schema(), max_tokens=64, timeout=DOCTOR_TIMEOUT - 2,
                purpose="hermes-qg-doctor",
            )
        advice = DoctorAdvice.model_validate(completion.data)
    except Exception:
        return doctor_model_result(report, "The model did not return a usable diagnosis.", state="error")

    diagnosis = "You can open a conversation."
    if advice.priority == "voice" and checks["voice"] == "warning":
        diagnosis = "To dictate messages, configure transcription in Hermes."
    elif advice.priority == "speech" and checks["speech"] == "warning":
        diagnosis = "To listen to responses, configure a speech engine in Hermes."
    actual_model = doctor_model_id(completion.model)
    if actual_model and actual_model != report.model:
        return doctor_model_result(report, "Hermes returned a different model ID.", state="warning",
                                   diagnosis=diagnosis, model=actual_model)
    return doctor_model_result(report, "The model responded to the test.", state="ok",
                               diagnosis=diagnosis, model=actual_model)


def mount_doctor_routes(routes, services):
    from starlette.concurrency import run_in_threadpool

    def refresh_checks(profile, report, storage):
        saved_storage = next(check for check in report.checks if check.id == "storage")
        if storage.state == "ok" and saved_storage.state == "repaired":
            storage = saved_storage
        model = next(check for check in report.checks if check.id == "model")
        report.checks = [storage, doctor_voice(profile), doctor_speech(), model]
        return report

    @routes.get("/doctor", response_model=DoctorReport, response_model_exclude_none=True)
    def doctor_status():
        profile = services.services
        report = doctor_state(profile.data_dir)
        storage = doctor_project_storage(profile.data_dir, initialize=False)
        if report is None:
            return doctor_prepare(profile, storage)
        return refresh_checks(profile, report, storage)

    @routes.post("/doctor", response_model=DoctorReport, response_model_exclude_none=True)
    async def start_doctor(body: DoctorStart):
        profile = services.services
        storage = await run_in_threadpool(doctor_project_storage, profile.data_dir, initialize=True)
        current = await run_in_threadpool(doctor_state, profile.data_dir)
        if current is not None:
            return await run_in_threadpool(refresh_checks, profile, current, storage)
        report = await run_in_threadpool(doctor_prepare, profile, storage)
        if report.state == "blocked":
            return report
        report.state = "running"
        previous = await run_in_threadpool(doctor_claim, profile.data_dir, report)
        if previous is not None:
            return previous
        report = await doctor_diagnose(profile, report)
        await run_in_threadpool(doctor_save, profile.data_dir, report)
        return report


def mount_voice_routes(routes):
    from hermes_cli.web_models import AudioTranscriptionRequest, TTSSpeakRequest
    from hermes_cli.web_routers.audio import speak_text, transcribe_audio_upload

    class VoiceRecording(BaseModel):
        model_config = ConfigDict(extra="forbid")
        audio: str = Field(min_length=1, max_length=16_000_000)
        mime: str = Field(pattern=r"^(audio/[a-zA-Z0-9.+-]+|video/webm)(;[^,]{1,60})?$")

    class VoiceSpeech(BaseModel):
        model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
        text: str = Field(min_length=1, max_length=40_000)

    @routes.post("/voice")
    async def transcribe(body: VoiceRecording):
        result = await transcribe_audio_upload(AudioTranscriptionRequest(
            data_url=f"data:{body.mime};base64,{body.audio}", mime_type=body.mime,
        ))
        return {"transcription": result["transcript"]}

    @routes.post("/voice/speak")
    async def speak(body: VoiceSpeech):
        from starlette.concurrency import run_in_threadpool
        try:
            limit = await run_in_threadpool(voice_speech_limit)
        except Exception:
            limit = None
        if limit is None:
            raise HTTPException(409, "Configure an available speech engine in Hermes settings.")
        if len(body.text) > limit:
            raise HTTPException(422, f"The speech engine accepts {limit} characters at a time.")
        try:
            result = await speak_text(TTSSpeakRequest(text=body.text))
        except HTTPException as exc:
            raise HTTPException(503, "The speech engine did not respond. Check its connection in Hermes.") from exc
        data_url = result.get("data_url", "")
        if not isinstance(data_url, str) or not re.fullmatch(
                r"data:audio/(?:mpeg|ogg|wav|flac);base64,[A-Za-z0-9+/]+={0,2}", data_url):
            raise HTTPException(502, "The speech engine returned unreadable audio.")
        return {"data_url": data_url}


def project_usage(days: int):
    """Session-based detail for Hermes profiles backed by the native SQLite store."""
    from hermes_cli.web_server_sessions import _session_db_path_for_profile

    db = _session_db_path_for_profile(None)
    if not db.is_file():
        return None
    cutoff = time.time() - days * 86_400
    try:
        with closing(sqlite3.connect(db.as_uri() + "?mode=ro", uri=True, timeout=2)) as connection:
            connection.row_factory = sqlite3.Row
            columns = {row["name"] for row in connection.execute("PRAGMA table_info(sessions)")}
            fields = {"id", "source", "cwd", "git_repo_root", "started_at", "ended_at",
                      "input_tokens", "output_tokens", "actual_cost_usd", "estimated_cost_usd"}
            if not fields.issubset(columns):
                return None
            usage = """SUM(COALESCE(input_tokens, 0) + COALESCE(output_tokens, 0)) AS tokens,
                SUM(CASE WHEN ended_at >= started_at THEN ended_at - started_at END) AS elapsed_seconds,
                SUM(actual_cost_usd) AS actual_cost, SUM(estimated_cost_usd) AS estimated_cost,
                COUNT(*) AS sessions"""
            projects = connection.execute(f"""
                SELECT COALESCE(NULLIF(git_repo_root, ''), NULLIF(cwd, '')) AS project, {usage}
                FROM sessions WHERE started_at > :cutoff
                GROUP BY project ORDER BY tokens DESC, project LIMIT 200
                """, {"cutoff": cutoff})
            by_project = [dict(row) for row in projects]
            exact_total = dict(connection.execute("""
                SELECT SUM(actual_cost_usd) AS total_actual_cost,
                       SUM(estimated_cost_usd) AS total_estimated_cost
                FROM sessions WHERE started_at > ?
                """, (cutoff,)).fetchone())
            # A newer session records its cron identity in native metadata. Legacy ids
            # retain the same job id prefix, including one-shots that were removed.
            if "origin_json" not in columns:
                return {"by_project": by_project, "session_costs": exact_total}
            routines = connection.execute(f"""
                SELECT COALESCE(
                    CASE WHEN json_valid(origin_json) THEN json_extract(origin_json, '$.cron_job_id') END,
                    CASE WHEN id GLOB 'cron_*_*' THEN substr(substr(id, 6), 1, instr(substr(id, 6), '_') - 1) END
                ) AS job_id, {usage}
                FROM sessions WHERE started_at > :cutoff AND source = 'cron'
                GROUP BY job_id ORDER BY tokens DESC, job_id LIMIT 200
                """, {"cutoff": cutoff})
            by_routine = [dict(row) for row in routines]
            return {"by_project": by_project, "by_routine": by_routine, "session_costs": exact_total}
    except sqlite3.Error:
        # The native total report remains available on backends without SQLite detail.
        return None
