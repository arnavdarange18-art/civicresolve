"""Import and verify an SQLite backup in one transaction, refusing conflicting records."""
import json
import os
from pathlib import Path
import sqlite3
import sys

import psycopg
from psycopg.types.json import Jsonb


def migrate(source):
    with sqlite3.connect(Path(source).resolve().as_uri() + "?mode=ro", uri=True) as src, psycopg.connect(os.environ["DATABASE_URL"]) as db:
        src.execute("BEGIN")
        db.execute("SELECT pg_advisory_xact_lock(18567191)")
        db.execute(Path(__file__).with_name("neon_schema.sql").read_text())
        for table, key in (("complaints", "id"), ("meta", "key"), ("videos", "id")):
            expected = {ident: raw if table == "videos" else json.loads(raw)
                        for ident, raw in src.execute(f"SELECT {key},data FROM {table}")}
            if expected:
                with db.cursor() as cur:
                    cur.executemany(f"INSERT INTO civic_{table} VALUES (%s,%s) ON CONFLICT DO NOTHING",
                                    [(ident, value if table == "videos" else Jsonb(value))
                                     for ident, value in expected.items()])
                actual = dict(db.execute(f"SELECT {key},data FROM civic_{table} WHERE {key}=ANY(%s)", (list(expected),)))
                if expected != actual:
                    raise ValueError(f"Conflicting {table} entries; aborting import")
            print(f"Verified {len(expected)} {table} entries", flush=True)
        for row in src.execute("SELECT id,email FROM subscribers"):
            db.execute("INSERT INTO civic_subscribers VALUES (%s,%s) ON CONFLICT DO NOTHING", row)
            assert db.execute("SELECT 1 FROM civic_subscribers WHERE id=%s AND email=%s", row).fetchone()


if __name__ == "__main__":
    migrate(sys.argv[1])
