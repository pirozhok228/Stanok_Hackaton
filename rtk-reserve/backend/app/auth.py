"""Регистрация, аутентификация и сессии пользователей (SQLite + Werkzeug)."""
from __future__ import annotations

import os
import secrets
import sqlite3
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from werkzeug.security import check_password_hash, generate_password_hash

DEFAULT_DB_PATH = Path(__file__).resolve().parent / "users.db"
SESSION_TTL_HOURS = 24


class AuthError(Exception):
    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


class AuthStore:
    def __init__(self, db_path: Path | str | None = None):
        env_path = os.environ.get("AUTH_DB_PATH")
        self.db_path = Path(db_path or env_path or DEFAULT_DB_PATH)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        return conn

    def _init_db(self) -> None:
        with self._lock, self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
                    display_name TEXT NOT NULL,
                    password_hash TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS sessions (
                    token TEXT PRIMARY KEY,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    expires_at TEXT NOT NULL
                );
                """
            )

    @staticmethod
    def _now() -> datetime:
        return datetime.now(timezone.utc)

    def _create_session(self, conn: sqlite3.Connection, user_id: int) -> tuple[str, str]:
        token = secrets.token_urlsafe(32)
        expires_at = (self._now() + timedelta(hours=SESSION_TTL_HOURS)).isoformat()
        conn.execute(
            "INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)",
            (token, user_id, expires_at),
        )
        return token, expires_at

    def register(self, username: str, password: str, display_name: str | None = None) -> dict[str, Any]:
        clean_user = (username or "").strip()
        clean_name = (display_name or "").strip() or clean_user
        raw_password = password or ""

        if len(clean_user) < 3 or len(clean_user) > 40:
            raise AuthError("invalid_username", "Логин должен содержать от 3 до 40 символов.", 400)
        if not all(ch.isalnum() or ch in ("_", "-", ".") for ch in clean_user):
            raise AuthError(
                "invalid_username",
                "Логин может содержать только латинские буквы, цифры, '_', '-' и '.'.",
                400,
            )
        if len(raw_password) < 6:
            raise AuthError("weak_password", "Пароль должен быть не короче 6 символов.", 400)
        if len(clean_name) > 80:
            raise AuthError("invalid_name", "Имя слишком длинное (максимум 80 символов).", 400)

        pw_hash = generate_password_hash(raw_password)
        now_iso = self._now().isoformat()

        with self._lock, self._connect() as conn:
            existing = conn.execute(
                "SELECT id FROM users WHERE username = ?",
                (clean_user,),
            ).fetchone()
            if existing is not None:
                raise AuthError("user_exists", "Пользователь с таким логином уже существует.", 409)

            cur = conn.execute(
                "INSERT INTO users (username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?)",
                (clean_user, clean_name, pw_hash, now_iso),
            )
            user_id = int(cur.lastrowid)
            token, _ = self._create_session(conn, user_id)

        return {
            "token": token,
            "user": {
                "id": user_id,
                "username": clean_user,
                "display_name": clean_name,
            },
        }

    def login(self, username: str, password: str) -> dict[str, Any]:
        clean_user = (username or "").strip()
        raw_password = password or ""
        if not clean_user or not raw_password:
            raise AuthError("missing_credentials", "Введите логин и пароль.", 400)

        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT id, username, display_name, password_hash FROM users WHERE username = ?",
                (clean_user,),
            ).fetchone()
            if row is None or not check_password_hash(row["password_hash"], raw_password):
                raise AuthError("invalid_credentials", "Неверный логин или пароль.", 401)

            token, _ = self._create_session(conn, int(row["id"]))

        return {
            "token": token,
            "user": {
                "id": int(row["id"]),
                "username": row["username"],
                "display_name": row["display_name"],
            },
        }

    def get_user_by_token(self, token: str | None) -> dict[str, Any] | None:
        clean_token = (token or "").strip()
        if not clean_token:
            return None

        now_iso = self._now().isoformat()
        with self._lock, self._connect() as conn:
            conn.execute("DELETE FROM sessions WHERE expires_at <= ?", (now_iso,))
            row = conn.execute(
                """
                SELECT u.id, u.username, u.display_name
                FROM sessions s
                JOIN users u ON u.id = s.user_id
                WHERE s.token = ? AND s.expires_at > ?
                """,
                (clean_token, now_iso),
            ).fetchone()
            if row is None:
                return None
            return {
                "id": int(row["id"]),
                "username": row["username"],
                "display_name": row["display_name"],
            }

    def logout(self, token: str | None) -> None:
        clean_token = (token or "").strip()
        if not clean_token:
            return
        with self._lock, self._connect() as conn:
            conn.execute("DELETE FROM sessions WHERE token = ?", (clean_token,))