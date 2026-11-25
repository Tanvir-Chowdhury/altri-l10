"""Rules report: every computed value from spec 2.6 as JSON, for APP_NOW.

    python -m app.report                 # freshly seeded throwaway schema (default)
    python -m app.report --current-db    # the live database as it is now
    APP_NOW=2026-12-01T15:00:00Z python -m app.report

By default the report builds a temporary Postgres schema, seeds it, computes
the report and drops the schema, so it is always "a freshly seeded database"
and never touches app data.
"""

from __future__ import annotations

import json
import os
import sys
import uuid

from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from . import config, models  # noqa: F401
from .db import Base, SessionLocal
from .seed import seed
from .services import rules_report


def fresh_report(now) -> dict:
    schema = f"report_{uuid.uuid4().hex[:12]}"
    admin = create_engine(config.DATABASE_URL)
    with admin.begin() as conn:
        conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    try:
        eng = create_engine(config.DATABASE_URL, connect_args={"options": f"-csearch_path={schema}"})
        Base.metadata.create_all(eng)
        with Session(eng) as db:
            seed(db)
            return rules_report(db, now)
    finally:
        eng.dispose()
        with admin.begin() as conn:
            conn.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        admin.dispose()


def main() -> None:
    now = config.parse_now(os.environ.get("APP_NOW", config.DEFAULT_NOW))
    if "--current-db" in sys.argv:
        with SessionLocal() as db:
            report = rules_report(db, now)
    else:
        report = fresh_report(now)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
