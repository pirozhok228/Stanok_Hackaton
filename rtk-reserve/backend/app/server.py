"""HTTP-слой (Flask). Сеанс хранится в памяти процесса."""
from __future__ import annotations

import json
import threading
from pathlib import Path

from flask import Flask, Response, jsonify, request, send_from_directory

from .allocator import DatasetError, Session, StateError, parse_dataset

ROOT = Path(__file__).resolve().parents[2]

app = Flask(__name__, static_folder=None)
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024
app.json.ensure_ascii = False

_lock = threading.Lock()
_session: Session | None = None


def _err(code: str, message: str, status: int):
    return jsonify({"error": {"code": code, "message": message}}), status


@app.after_request
def _cors(resp):
    resp.headers["Access-Control-Allow-Origin"] = "*"
    resp.headers["Access-Control-Allow-Headers"] = "Content-Type"
    resp.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    return resp


@app.errorhandler(413)
def _too_big(_):
    return _err("file_too_large", "Файл слишком большой", 413)


# API

@app.post("/api/import")
def import_file():
    """Тело запроса = сам JSON-файл (fetch(url, {method:'POST', body: file}))."""
    global _session
    try:
        stock, reqs = parse_dataset(request.get_data())
    except DatasetError as e:
        return _err("invalid_dataset", str(e), 400)
    with _lock:
        _session = Session(stock, reqs)
        return jsonify(_session.snapshot())


@app.get("/api/state")
def state():
    """?status=waiting|reserved|cancelled  &material=CORD — необязательные фильтры."""
    with _lock:
        if _session is None:
            return jsonify({"loaded": False})
        return jsonify(
            _session.snapshot(request.args.get("status"), request.args.get("material"))
        )


@app.post("/api/requests/<rid>/cancel")
def cancel(rid: str):
    with _lock:
        if _session is None:
            return _err("no_data", "Сначала загрузите файл", 409)
        try:
            _session.cancel(rid)
        except StateError as e:
            return _err(e.code, e.message, 404 if e.code == "not_found" else 409)
        return jsonify(_session.snapshot())


@app.get("/api/export")
def export():
    with _lock:
        if _session is None:
            return _err("no_data", "Сначала загрузите файл", 409)
        body = json.dumps(_session.export(), ensure_ascii=False, indent=2)
    return Response(
        body.encode("utf-8"),
        mimetype="application/json",
        headers={"Content-Disposition": 'attachment; filename="result.json"'},
    )


# статика фронтенда (frontend/)

def _static_dir() -> Path | None:
    for d in (ROOT / "frontend" / "dist", ROOT / "frontend"):
        if (d / "index.html").exists():
            return d
    return None


@app.get("/")
@app.get("/<path:path>")
def frontend(path: str = "index.html"):
    d = _static_dir()
    if d is None:
        return jsonify({"message": "Фронтенд ещё не добавлен. API: /api/state"})
    return send_from_directory(d, path)
