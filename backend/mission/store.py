"""One warehouse. Serialize changes across API workers, keep each day separate."""

import os
import json
import sqlite3
import secrets
from functools import lru_cache
from datetime import datetime, timezone, timedelta
from contextlib import contextmanager

HK = timezone(timedelta(hours=8))


def now():
    return datetime.now(HK)


def uid():
    return secrets.token_hex(12)


class Store:
    def __init__(self, conn, pg):
        self.conn, self.pg = conn, pg
        self.prefix = "mission." if pg else ""

    def run(self, sql, *args):
        return self.conn.execute(
            sql.replace("@", self.prefix).replace("?", "%s" if self.pg else "?"), args
        )

    def get(self, key, default=None):
        row = self.run("SELECT data FROM @docs WHERE id=?", key).fetchone()
        return json.loads(row[0]) if row else default

    def put(self, key, value):
        self.run(
            "INSERT INTO @docs VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
            key,
            json.dumps(value, ensure_ascii=False),
        )

    def day(self, date):
        return self.get(
            "day:" + date, dict(shifts={}, tasks=[], generated=[], revision=0)
        )

    def save(self, date, day):
        day["revision"] += 1
        self.put("day:" + date, day)

    def log(self, actor, message, date=None):
        stamp = now().isoformat(timespec="seconds")
        self.run(
            "INSERT INTO @events VALUES (?,?,?,?,?)",
            uid(),
            stamp,
            date or stamp[:10],
            actor,
            message,
        )

    def notify(self, person, message, key=None, task="", kind="info"):
        stamp = now().isoformat(timespec="seconds")
        note_id = (key or uid()) + ":" + person
        self.run(
            """INSERT INTO @notes (id,recipient,stamp,body,task,kind)
                    VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING""",
            note_id,
            person,
            stamp,
            message,
            task,
            kind,
        )
        return note_id


@contextmanager
def connect():
    url = os.getenv("MISSION_DATABASE_URL")
    path = os.getenv("MISSION_SQLITE")
    if url:
        import psycopg

        conn = psycopg.connect(url, connect_timeout=8, prepare_threshold=None)
    elif path and not os.getenv("RENDER"):
        conn = sqlite3.connect(path, timeout=10)
    else:
        from fastapi import HTTPException

        raise HTTPException(503, "Mission 尚未連接專用資料庫，請按部署指南設定。")
    try:
        if url:
            conn.execute("SELECT pg_advisory_xact_lock(73185239)")
        else:
            conn.execute("BEGIN IMMEDIATE")
        yield Store(conn, bool(url))
        conn.commit()
    finally:
        conn.close()


def database():
    ensure_schema(os.getenv("MISSION_DATABASE_URL"), os.getenv("MISSION_SQLITE"))
    return connect()


@lru_cache(maxsize=2)
def ensure_schema(url, path):
    initialize()


def initialize():
    with connect() as db:
        # PostgreSQL checks database CREATE before honoring IF NOT EXISTS.
        # A pre-provisioned schema only needs USAGE and CREATE on that schema.
        if (
            db.pg
            and not db.run(
                "SELECT 1 FROM pg_namespace WHERE nspname = 'mission'"
            ).fetchone()
        ):
            db.run("CREATE SCHEMA IF NOT EXISTS mission")
            db.run("REVOKE ALL ON SCHEMA mission FROM PUBLIC")
        db.run(
            "CREATE TABLE IF NOT EXISTS @docs (id TEXT PRIMARY KEY,data TEXT NOT NULL)"
        )
        db.run(
            "CREATE TABLE IF NOT EXISTS @events (id TEXT PRIMARY KEY,stamp TEXT,day TEXT,actor TEXT,body TEXT)"
        )
        db.run("CREATE INDEX IF NOT EXISTS events_day ON @events(day,stamp)")
        db.run(
            """CREATE TABLE IF NOT EXISTS @notes (id TEXT PRIMARY KEY,recipient TEXT,stamp TEXT,
              body TEXT,task TEXT,kind TEXT,seen INTEGER DEFAULT 0,tries INTEGER DEFAULT 0,
              retry BIGINT DEFAULT 0)"""
        )
        db.run("CREATE INDEX IF NOT EXISTS inbox ON @notes(recipient,stamp)")
        db.run("CREATE INDEX IF NOT EXISTS delivery ON @notes(retry,stamp)")
        if not db.get("settings"):
            db.put("settings", dict(before=10, late=5, ending=15))
            db.put("people", {})
            db.put("templates", {})
            db.put("requests", {})


if __name__ == "__main__":
    from dotenv import load_dotenv

    load_dotenv()
    initialize()
