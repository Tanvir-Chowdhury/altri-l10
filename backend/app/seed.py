"""Load seed.json. Safe to rerun: rows are inserted with ON CONFLICT DO NOTHING.

    python -m app.seed            # insert anything missing, keep existing data
    python -m app.seed --reset    # wipe every table, then seed (a fresh database)
"""

from __future__ import annotations

import json
import sys
from datetime import date
from decimal import Decimal
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from . import models as m
from .config import parse_now
from .db import Base, SessionLocal

SEED_PATH = Path(__file__).resolve().parent.parent / "seed.json"


def _d(raw):
    return None if raw is None else Decimal(str(raw))


def load_seed(path: Path = SEED_PATH) -> dict:
    return json.loads(path.read_text())


def seed_rows(data: dict) -> list[tuple[type, list[dict]]]:
    """Seed JSON mapped to table rows, in foreign-key order."""
    company = data["company"]
    meetings = []
    attendees = []
    ratings = []
    for mt in data["meetings"]:
        ended = parse_now(mt["ended_at"])
        meetings.append(
            dict(
                id=mt["id"],
                team_id=mt["team_id"],
                facilitator_id=mt["facilitator_id"],
                started_at=parse_now(mt["started_at"]),
                ended_at=ended,
                section="conclude",
                section_started_at=ended,
            )
        )
        attendees += [dict(meeting_id=mt["id"], user_id=u) for u in mt["attendee_ids"]]
        ratings += [dict(meeting_id=mt["id"], user_id=r["user_id"], rating=r["rating"]) for r in mt["ratings"]]

    return [
        (m.Company, [dict(id=company["id"], name=company["name"], timezone=company["timezone"])]),
        (m.Team, [dict(id=t["id"], name=t["name"], company_id=company["id"]) for t in data["teams"]]),
        (
            m.User,
            [dict(id=u["id"], name=u["name"], email=u["email"], role=u["role"], company_id=company["id"]) for u in data["users"]],
        ),
        (m.Membership, data["memberships"]),
        (
            m.Measurable,
            [
                dict(
                    id=x["id"],
                    team_id=x["team_id"],
                    name=x["name"],
                    owner_id=x["owner_id"],
                    unit=x["unit"],
                    goal_type=x["goal"]["type"],
                    goal_value=_d(x["goal"].get("value")),
                    goal_min=_d(x["goal"].get("min")),
                    goal_max=_d(x["goal"].get("max")),
                    position=i,
                )
                for i, x in enumerate(data["measurables"])
            ],
        ),
        (
            m.Score,
            [
                dict(measurable_id=s["measurable_id"], week_start=date.fromisoformat(s["week_start"]), value=_d(s["value"]))
                for s in data["scores"]
            ],
        ),
        (m.Rock, data["rocks"]),
        (m.Milestone, [{**x, "due_date": date.fromisoformat(x["due_date"])} for x in data["milestones"]]),
        (
            m.Issue,
            [
                dict(
                    id=i["id"],
                    team_id=i["team_id"],
                    title=i["title"],
                    owner_id=i["owner_id"],
                    priority=i["priority"],
                    created_at=parse_now(i["created_at"]),
                    solved_at=i["solved_at"] and parse_now(i["solved_at"]),
                    resolution_note=i["resolution_note"],
                    source_measurable_id=(i["source"] or {}).get("measurable_id"),
                    source_week_start=i["source"] and date.fromisoformat(i["source"]["week_start"]),
                )
                for i in data["issues"]
            ],
        ),
        (
            m.Todo,
            [
                {
                    **t,
                    "due_date": date.fromisoformat(t["due_date"]),
                    "done_at": t["done_at"] and parse_now(t["done_at"]),
                    "created_at": parse_now(t["created_at"]),
                }
                for t in data["todos"]
            ],
        ),
        (m.Meeting, meetings),
        (m.MeetingAttendee, attendees),
        (m.MeetingRating, ratings),
    ]


def seed(db: Session, reset: bool = False, data: dict | None = None) -> None:
    if reset:
        names = ", ".join(t.name for t in Base.metadata.sorted_tables)
        db.execute(text(f"TRUNCATE {names} CASCADE"))
    for model, rows in seed_rows(data or load_seed()):
        if rows:
            db.execute(insert(model).values(rows).on_conflict_do_nothing())
    db.commit()


if __name__ == "__main__":
    with SessionLocal() as session:
        seed(session, reset="--reset" in sys.argv)
    print("seeded" + (" (reset)" if "--reset" in sys.argv else ""))
