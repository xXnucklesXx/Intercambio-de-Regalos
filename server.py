import json
import mimetypes
import os
import queue
import sqlite3
import threading
import time
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
DB_PATH = Path(os.environ.get("DB_PATH", str(BASE_DIR / "gifts.db")))
DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()
USE_POSTGRES = DATABASE_URL.startswith(("postgres://", "postgresql://"))
PORT = int(os.environ.get("PORT", "8000"))
HOST = os.environ.get("HOST", "0.0.0.0")

if USE_POSTGRES:
    import psycopg
    from psycopg.rows import dict_row

db_lock = threading.Lock()
sse_lock = threading.Lock()
sse_clients: set[queue.Queue] = set()


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_sqlite_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def get_pg_connection():
    return psycopg.connect(DATABASE_URL, row_factory=dict_row)


def init_db() -> None:
    if USE_POSTGRES:
        with get_pg_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    CREATE TABLE IF NOT EXISTS gifts (
                        id SERIAL PRIMARY KEY,
                        person TEXT NOT NULL,
                        gift TEXT NOT NULL,
                        notes TEXT NOT NULL DEFAULT '',
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL
                    )
                    """
                )
            conn.commit()
        return

    with db_lock:
        conn = get_sqlite_connection()
        try:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS gifts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    person TEXT NOT NULL,
                    gift TEXT NOT NULL,
                    notes TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            conn.commit()
        finally:
            conn.close()


def broadcast_update(action: str, gift_id: int | None = None) -> None:
    payload = json.dumps({"type": "update", "action": action, "id": gift_id, "ts": time.time()})
    with sse_lock:
        dead: list[queue.Queue] = []
        for client_q in sse_clients:
            try:
                client_q.put_nowait(payload)
            except queue.Full:
                dead.append(client_q)
        for q in dead:
            sse_clients.discard(q)


def list_gifts() -> list[dict]:
    if USE_POSTGRES:
        with get_pg_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT id, person, gift, notes, created_at, updated_at FROM gifts ORDER BY id DESC"
                )
                return list(cur.fetchall())

    with db_lock:
        conn = get_sqlite_connection()
        try:
            rows = conn.execute(
                "SELECT id, person, gift, notes, created_at, updated_at FROM gifts ORDER BY id DESC"
            ).fetchall()
            return [dict(row) for row in rows]
        finally:
            conn.close()


def create_gift(person: str, gift: str, notes: str) -> dict:
    ts = now_iso()
    if USE_POSTGRES:
        with get_pg_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO gifts (person, gift, notes, created_at, updated_at)
                    VALUES (%s, %s, %s, %s, %s)
                    RETURNING id, person, gift, notes, created_at, updated_at
                    """,
                    (person, gift, notes, ts, ts),
                )
                item = dict(cur.fetchone())
            conn.commit()
    else:
        with db_lock:
            conn = get_sqlite_connection()
            try:
                cur = conn.execute(
                    "INSERT INTO gifts (person, gift, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
                    (person, gift, notes, ts, ts),
                )
                conn.commit()
                gift_id = cur.lastrowid
                row = conn.execute(
                    "SELECT id, person, gift, notes, created_at, updated_at FROM gifts WHERE id = ?",
                    (gift_id,),
                ).fetchone()
                item = dict(row)
            finally:
                conn.close()
    broadcast_update("create", item["id"])
    return item


def update_gift(gift_id: int, person: str, gift: str, notes: str) -> dict | None:
    ts = now_iso()
    if USE_POSTGRES:
        with get_pg_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE gifts
                    SET person = %s, gift = %s, notes = %s, updated_at = %s
                    WHERE id = %s
                    RETURNING id, person, gift, notes, created_at, updated_at
                    """,
                    (person, gift, notes, ts, gift_id),
                )
                row = cur.fetchone()
            conn.commit()
            if row is None:
                return None
            item = dict(row)
    else:
        with db_lock:
            conn = get_sqlite_connection()
            try:
                cur = conn.execute(
                    "UPDATE gifts SET person = ?, gift = ?, notes = ?, updated_at = ? WHERE id = ?",
                    (person, gift, notes, ts, gift_id),
                )
                conn.commit()
                if cur.rowcount == 0:
                    return None
                row = conn.execute(
                    "SELECT id, person, gift, notes, created_at, updated_at FROM gifts WHERE id = ?",
                    (gift_id,),
                ).fetchone()
                item = dict(row)
            finally:
                conn.close()
    broadcast_update("update", gift_id)
    return item


def delete_gift(gift_id: int) -> bool:
    if USE_POSTGRES:
        with get_pg_connection() as conn:
            with conn.cursor() as cur:
                cur.execute("DELETE FROM gifts WHERE id = %s", (gift_id,))
                deleted = cur.rowcount > 0
            conn.commit()
    else:
        with db_lock:
            conn = get_sqlite_connection()
            try:
                cur = conn.execute("DELETE FROM gifts WHERE id = ?", (gift_id,))
                conn.commit()
                deleted = cur.rowcount > 0
            finally:
                conn.close()
    if deleted:
        broadcast_update("delete", gift_id)
    return deleted


def validate_gift_payload(data: dict) -> tuple[str, str, str] | tuple[None, str]:
    person = str(data.get("person", "")).strip()
    gift = str(data.get("gift", "")).strip()
    notes = str(data.get("notes", "")).strip()

    if not person:
        return None, "Por favor escribe el nombre de la persona."
    if not gift:
        return None, "Por favor escribe qué regalo deseas."
    if len(person) > 60:
        return None, "El nombre es demasiado largo (máximo 60 caracteres)."
    if len(gift) > 160:
        return None, "El nombre del regalo es demasiado largo (máximo 160 caracteres)."
    if len(notes) > 500:
        return None, "Las notas son demasiado largas (máximo 500 caracteres)."
    return person, gift, notes


class WishlistHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args) -> None:
        print(f"[{self.log_date_time_string()}] {self.address_string()} - {format % args}")

    def send_json(self, payload: dict | list, status: int = HTTPStatus.OK) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def read_json_body(self) -> dict | None:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return None
        if length <= 0 or length > 65536:
            return None
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
            return data if isinstance(data, dict) else None
        except (UnicodeDecodeError, json.JSONDecodeError):
            return None

    def serve_static(self, rel_path: str) -> None:
        clean_rel = rel_path.lstrip("/") or "index.html"
        target = (STATIC_DIR / clean_rel).resolve()
        if not str(target).startswith(str(STATIC_DIR.resolve())) or not target.is_file():
            self.send_error(HTTPStatus.NOT_FOUND, "Archivo no encontrado")
            return

        content = target.read_bytes()
        mime_type, _ = mimetypes.guess_type(str(target))
        if not mime_type:
            mime_type = "application/octet-stream"
        if mime_type.startswith("text/") or mime_type in ("application/javascript", "application/json"):
            mime_type = f"{mime_type}; charset=utf-8"

        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", mime_type)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(content)

    def handle_sse(self) -> None:
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.end_headers()

        client_q: queue.Queue = queue.Queue(maxsize=32)
        with sse_lock:
            sse_clients.add(client_q)

        try:
            self.wfile.write(b"event: connected\ndata: {}\n\n")
            self.wfile.flush()
            while True:
                try:
                    msg = client_q.get(timeout=20)
                    chunk = f"event: update\ndata: {msg}\n\n".encode("utf-8")
                    self.wfile.write(chunk)
                    self.wfile.flush()
                except queue.Empty:
                    self.wfile.write(b": keepalive\n\n")
                    self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            pass
        finally:
            with sse_lock:
                sse_clients.discard(client_q)

    def parse_gift_id(self, path: str) -> int | None:
        parts = [p for p in path.split("/") if p]
        if len(parts) == 3 and parts[0] == "api" and parts[1] == "gifts":
            try:
                return int(parts[2])
            except ValueError:
                return None
        return None

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/" or path == "/index.html":
            self.serve_static("index.html")
        elif path.startswith("/static/"):
            self.serve_static(path[len("/static/"):])
        elif path == "/api/gifts":
            self.send_json({"gifts": list_gifts()})
        elif path == "/api/events":
            self.handle_sse()
        elif path == "/api/health":
            self.send_json({"status": "ok", "storage": "postgres" if USE_POSTGRES else "sqlite"})
        else:
            self.send_error(HTTPStatus.NOT_FOUND, "Ruta no encontrada")

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path != "/api/gifts":
            self.send_error(HTTPStatus.NOT_FOUND, "Ruta no encontrada")
            return

        data = self.read_json_body()
        if data is None:
            self.send_json({"error": "Datos inválidos."}, HTTPStatus.BAD_REQUEST)
            return

        validated = validate_gift_payload(data)
        if validated[0] is None:
            self.send_json({"error": validated[1]}, HTTPStatus.BAD_REQUEST)
            return

        person, gift, notes = validated
        item = create_gift(person, gift, notes)
        self.send_json({"gift": item}, HTTPStatus.CREATED)

    def do_PUT(self) -> None:
        parsed = urlparse(self.path)
        gift_id = self.parse_gift_id(parsed.path)
        if gift_id is None:
            self.send_error(HTTPStatus.NOT_FOUND, "Regalo no encontrado")
            return

        data = self.read_json_body()
        if data is None:
            self.send_json({"error": "Datos inválidos."}, HTTPStatus.BAD_REQUEST)
            return

        validated = validate_gift_payload(data)
        if validated[0] is None:
            self.send_json({"error": validated[1]}, HTTPStatus.BAD_REQUEST)
            return

        person, gift, notes = validated
        item = update_gift(gift_id, person, gift, notes)
        if item is None:
            self.send_json({"error": "El regalo ya no existe."}, HTTPStatus.NOT_FOUND)
            return
        self.send_json({"gift": item})

    def do_DELETE(self) -> None:
        parsed = urlparse(self.path)
        gift_id = self.parse_gift_id(parsed.path)
        if gift_id is None:
            self.send_error(HTTPStatus.NOT_FOUND, "Regalo no encontrado")
            return

        if not delete_gift(gift_id):
            self.send_json({"error": "El regalo ya no existe."}, HTTPStatus.NOT_FOUND)
            return
        self.send_json({"deleted": True, "id": gift_id})


def main() -> None:
    init_db()
    server = ThreadingHTTPServer((HOST, PORT), WishlistHandler)
    storage_name = "PostgreSQL" if USE_POSTGRES else f"SQLite ({DB_PATH})"
    print(f"Lista de Navidad corriendo en http://localhost:{PORT} usando {storage_name}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nCerrando servidor...")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
