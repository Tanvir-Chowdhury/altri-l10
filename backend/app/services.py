"""Read models: load rows and apply app.rules. Shared by the API and the rules report."""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import models as m
from . import rules
from .config import iso


def num(v: Optional[Decimal]):
    """Decimal to a JSON number without float noise (3.0 -> 3, 2.5 -> 2.5)."""
    if v is None:
        return None
    return int(v) if v == v.to_integral_value() else float(v)


def goal_of(x: m.Measurable) -> rules.Goal:
    return rules.Goal(x.goal_type, x.goal_value, x.goal_min, x.goal_max)


def goal_json(x: m.Measurable) -> dict:
    if x.goal_type == "between":
        return {"type": "between", "min": num(x.goal_min), "max": num(x.goal_max)}
    return {"type": x.goal_type, "value": num(x.goal_value)}


# Scorecard


def measurables(db: Session, team_id: str) -> list[m.Measurable]:
    return list(db.scalars(select(m.Measurable).where(m.Measurable.team_id == team_id).order_by(m.Measurable.position, m.Measurable.id)))


def scores_by_measurable(db: Session, ids: list[str], weeks: list[date]) -> dict[str, dict[date, m.Score]]:
    out: dict[str, dict[date, m.Score]] = defaultdict(dict)
    if ids:
        for s in db.scalars(select(m.Score).where(m.Score.measurable_id.in_(ids), m.Score.week_start.in_(weeks))):
            out[s.measurable_id][s.week_start] = s
    return out


def statuses_for_week(db: Session, team_id: str, week: date, now_week: date) -> dict[str, str]:
    ms = measurables(db, team_id)
    scores = scores_by_measurable(db, [x.id for x in ms], [week])
    return {
        x.id: rules.measurable_status(getattr(scores[x.id].get(week), "value", None), goal_of(x), week, now_week)
        for x in ms
    }


def scorecard(db: Session, team_id: str, now: datetime) -> dict:
    weeks = rules.scorecard_weeks(now)
    now_week = weeks[-1]
    ms = measurables(db, team_id)
    scores = scores_by_measurable(db, [x.id for x in ms], weeks)
    open_issues = {
        (i.source_measurable_id, i.source_week_start): i.id
        for i in db.scalars(
            select(m.Issue).where(m.Issue.team_id == team_id, m.Issue.solved_at.is_(None), m.Issue.source_measurable_id.is_not(None))
        )
    }
    rows = []
    for x in ms:
        cells = []
        for w in weeks:
            s = scores[x.id].get(w)
            value = s.value if s else None
            cells.append(
                {
                    "week_start": w.isoformat(),
                    "value": num(value),
                    "status": rules.measurable_status(value, goal_of(x), w, now_week),
                    "issue_id": open_issues.get((x.id, w)),
                }
            )
        rows.append(
            {"id": x.id, "name": x.name, "owner_id": x.owner_id, "unit": x.unit, "goal": goal_json(x), "cells": cells}
        )
    return {
        "weeks": [w.isoformat() for w in weeks],
        "current_week": now_week.isoformat(),
        "last_closed_week": rules.last_closed_week(now).isoformat(),
        "measurables": rows,
    }


# To-Dos


def todos(db: Session, team_id: str) -> list[m.Todo]:
    return list(db.scalars(select(m.Todo).where(m.Todo.team_id == team_id).order_by(m.Todo.due_date, m.Todo.id)))


def todo_facts(rows: list[m.Todo]) -> list[rules.TodoFacts]:
    return [rules.TodoFacts(t.id, t.due_date, t.done_at) for t in rows]


def todo_json(t: m.Todo, today: date) -> dict:
    return {
        "id": t.id,
        "title": t.title,
        "owner_id": t.owner_id,
        "due_date": t.due_date.isoformat(),
        "done_at": iso(t.done_at),
        "source_issue_id": t.source_issue_id,
        "created_at": iso(t.created_at),
        "overdue": rules.is_overdue(t.due_date, t.done_at, today),
    }


def todo_list(db: Session, team_id: str, now: datetime) -> dict:
    today = rules.local_date(now)
    rows = todos(db, team_id)
    week = rules.last_closed_week(now)
    return {
        "todos": [todo_json(t, today) for t in rows],
        "last_closed_week": week.isoformat(),
        "completion": rules.todo_completion(todo_facts(rows), week),
    }


# Rocks


def rocks(db: Session, team_id: str, now: datetime) -> list[dict]:
    today = rules.local_date(now)
    rs = list(
        db.scalars(
            select(m.Rock).where(m.Rock.team_id == team_id, m.Rock.quarter == rules.quarter_of(today)).order_by(m.Rock.id)
        )
    )
    ms_by_rock: dict[str, list[m.Milestone]] = defaultdict(list)
    if rs:
        for ms in db.scalars(
            select(m.Milestone).where(m.Milestone.rock_id.in_([r.id for r in rs])).order_by(m.Milestone.due_date, m.Milestone.id)
        ):
            ms_by_rock[ms.rock_id].append(ms)
    out = []
    for r in rs:
        facts = [rules.MilestoneFacts(x.due_date, x.done) for x in ms_by_rock[r.id]]
        out.append(
            {
                "id": r.id,
                "title": r.title,
                "owner_id": r.owner_id,
                "quarter": r.quarter,
                "seeded_status": r.status,
                "status": rules.rock_status(r.status, facts, today),
                "progress_percent": rules.rock_progress(r.status, facts),
                "milestones": [
                    {
                        "id": x.id,
                        "title": x.title,
                        "due_date": x.due_date.isoformat(),
                        "done": x.done,
                        "past_due": not x.done and x.due_date < today,
                    }
                    for x in ms_by_rock[r.id]
                ],
            }
        )
    return out


# Issues


def issue_json(i: m.Issue) -> dict:
    return {
        "id": i.id,
        "title": i.title,
        "owner_id": i.owner_id,
        "priority": i.priority,
        "created_at": iso(i.created_at),
        "solved_at": iso(i.solved_at),
        "resolution_note": i.resolution_note,
        "source": (
            {"measurable_id": i.source_measurable_id, "week_start": i.source_week_start.isoformat()}
            if i.source_measurable_id
            else None
        ),
    }


def open_issues(db: Session, team_id: str) -> list[m.Issue]:
    rows = db.scalars(select(m.Issue).where(m.Issue.team_id == team_id, m.Issue.solved_at.is_(None)))
    return sorted(rows, key=lambda i: rules.issue_sort_key(i.priority, i.created_at, i.id))


def solved_issues(db: Session, team_id: str) -> list[m.Issue]:
    return list(
        db.scalars(
            select(m.Issue).where(m.Issue.team_id == team_id, m.Issue.solved_at.is_not(None)).order_by(m.Issue.solved_at.desc())
        )
    )


# Meetings


def meeting_summary(db: Session, mt: m.Meeting) -> dict:
    """Summary of an ended meeting, computed from the data (see DECISIONS.md on freezing)."""
    week = rules.last_closed_week(mt.started_at)
    end = mt.ended_at
    solved = db.scalars(
        select(m.Issue.id).where(m.Issue.team_id == mt.team_id, m.Issue.solved_at >= mt.started_at, m.Issue.solved_at <= end)
    )
    created = db.scalars(
        select(m.Todo.id).where(m.Todo.team_id == mt.team_id, m.Todo.created_at >= mt.started_at, m.Todo.created_at <= end)
    )
    attendees = db.scalars(select(m.MeetingAttendee.user_id).where(m.MeetingAttendee.meeting_id == mt.id))
    ratings = db.scalars(select(m.MeetingRating.rating).where(m.MeetingRating.meeting_id == mt.id))
    rating = rules.meeting_rating(ratings)
    return {
        "scorecard_week": week.isoformat(),
        "measurable_status": statuses_for_week(db, mt.team_id, week, rules.current_week(mt.started_at)),
        "issues_solved": sorted(solved),
        "todos_created": sorted(created),
        "attendee_ids": sorted(attendees),
        "rating": None if rating is None else float(rating),
    }


def ended_meetings(db: Session, team_id: str) -> list[m.Meeting]:
    return list(
        db.scalars(select(m.Meeting).where(m.Meeting.team_id == team_id, m.Meeting.ended_at.is_not(None)).order_by(m.Meeting.started_at))
    )


# Rules report (format in README)


def rules_report(db: Session, now: datetime) -> dict:
    weeks = rules.scorecard_weeks(now)
    today = rules.local_date(now)
    teams = {}
    for team in db.scalars(select(m.Team).order_by(m.Team.id)):
        sc = scorecard(db, team.id, now)
        rows = todos(db, team.id)
        facts = todo_facts(rows)
        teams[team.id] = {
            "measurable_status": {x["id"]: {c["week_start"]: c["status"] for c in x["cells"]} for x in sc["measurables"]},
            "todo_completion": {w.isoformat(): rules.todo_completion(facts, w) for w in weeks},
            "overdue_todos": sorted(t.id for t in rows if rules.is_overdue(t.due_date, t.done_at, today)),
            "rocks": {r["id"]: {"status": r["status"], "progress_percent": r["progress_percent"]} for r in rocks(db, team.id, now)},
            "issue_order": [i.id for i in open_issues(db, team.id)],
            "meetings": {mt.id: meeting_summary(db, mt) for mt in ended_meetings(db, team.id) if mt.ended_at <= now},
        }
    return {"now": iso(now), "teams": teams}
