"""Team page API: Scorecard, Issues, To-Dos, Rocks. All routes are scoped to a team."""

from __future__ import annotations

import uuid
from datetime import date, timedelta
from decimal import Decimal
from typing import Annotated, Literal, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field, StringConstraints, field_validator
from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from .. import models as m
from .. import rules, services
from ..auth import TeamAccess, current_user, team_access, team_ids_for, team_writer
from ..config import clock
from ..db import get_db
from ..realtime import hub

router = APIRouter(prefix="/api", tags=["team"])

Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Note = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
Priority = Optional[Annotated[int, Field(ge=1, le=5)]]


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:10]}"


def notify(bg: BackgroundTasks, team_id: str, *topics: str) -> None:
    bg.add_task(hub.publish, team_id, *topics)


def user_json(u: m.User) -> dict:
    return {"id": u.id, "name": u.name, "email": u.email, "role": u.role}


# Me and teams


@router.get("/me")
def me(user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    ids = team_ids_for(db, user)
    teams = {t.id: t for t in db.scalars(select(m.Team).where(m.Team.id.in_(ids)))}
    return {"user": user_json(user), "teams": [{"id": i, "name": teams[i].name} for i in ids]}


@router.get("/teams/{team_id}")
def team(access: TeamAccess = Depends(team_access), db: Session = Depends(get_db)):
    """Team header data: members (owners resolve against these) and the app's notion of now."""
    now = clock.now()
    members = db.scalars(
        select(m.User).join(m.Membership, m.Membership.user_id == m.User.id).where(m.Membership.team_id == access.team.id).order_by(m.User.name)
    ).all()
    # Owners can be anyone referenced by team data, e.g. an Admin from another team.
    referenced = set(
        db.scalars(
            text(
                "SELECT owner_id FROM issues WHERE team_id=:t UNION SELECT owner_id FROM todos WHERE team_id=:t"
                " UNION SELECT owner_id FROM measurables WHERE team_id=:t UNION SELECT owner_id FROM rocks WHERE team_id=:t"
            ),
            {"t": access.team.id},
        )
    )
    others = db.scalars(select(m.User).where(m.User.id.in_(referenced - {u.id for u in members}))).all()
    return {
        "id": access.team.id,
        "name": access.team.name,
        "members": [user_json(u) for u in members],
        "assignable_ids": [u.id for u in members if u.role != "observer"],
        "users": [user_json(u) for u in [*members, *others]],
        "can_write": access.can_write,
        "now": now.isoformat(),
        "today": rules.local_date(now).isoformat(),
        "current_week": rules.current_week(now).isoformat(),
        "last_closed_week": rules.last_closed_week(now).isoformat(),
        "quarter": rules.quarter_of(rules.local_date(now)),
    }


# Scorecard


@router.get("/teams/{team_id}/scorecard")
def scorecard(access: TeamAccess = Depends(team_access), db: Session = Depends(get_db)):
    return services.scorecard(db, access.team.id, clock.now())


class ScoreIn(BaseModel):
    value: Optional[Decimal] = Field(default=None, description="null clears the score")

    @field_validator("value")
    @classmethod
    def finite(cls, v: Optional[Decimal]):
        if v is not None and (not v.is_finite() or abs(v) >= Decimal("1e12")):
            raise ValueError("score must be a finite number below 1e12")
        return v


def editable_measurable(db: Session, access: TeamAccess, measurable_id: str, week: date) -> m.Measurable:
    x = db.get(m.Measurable, measurable_id)
    if x is None or x.team_id != access.team.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Measurable not found")
    if week not in rules.scorecard_weeks(clock.now()):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Week must be a Monday within the 13 scorecard weeks")
    return x


@router.put("/teams/{team_id}/measurables/{measurable_id}/scores/{week}")
def put_score(
    measurable_id: str,
    week: date,
    body: ScoreIn,
    bg: BackgroundTasks,
    access: TeamAccess = Depends(team_writer),
    db: Session = Depends(get_db),
):
    """Last save wins."""
    editable_measurable(db, access, measurable_id, week)
    if body.value is None:
        db.execute(m.Score.__table__.delete().where(m.Score.measurable_id == measurable_id, m.Score.week_start == week))
    else:
        stmt = insert(m.Score).values(
            measurable_id=measurable_id, week_start=week, value=body.value, updated_at=clock.now(), updated_by=access.user.id
        )
        db.execute(
            stmt.on_conflict_do_update(
                index_elements=["measurable_id", "week_start"],
                set_={"value": stmt.excluded.value, "updated_at": stmt.excluded.updated_at, "updated_by": stmt.excluded.updated_by},
            )
        )
    db.commit()
    notify(bg, access.team.id, "scorecard")
    return {"measurable_id": measurable_id, "week_start": week.isoformat(), "value": services.num(body.value)}


@router.post("/teams/{team_id}/measurables/{measurable_id}/scores/{week}/issue")
def make_it_an_issue(
    measurable_id: str,
    week: date,
    response: Response,
    bg: BackgroundTasks,
    access: TeamAccess = Depends(team_writer),
    db: Session = Depends(get_db),
):
    """Create the Issue for an off-track cell, or return the existing unsolved one.

    Duplicate-free under concurrency: the partial unique index
    uq_issue_unsolved_source plus INSERT .. ON CONFLICT DO NOTHING lets Postgres
    pick exactly one winner; everyone else reads the winner's row.
    """
    x = editable_measurable(db, access, measurable_id, week)
    score = db.get(m.Score, {"measurable_id": measurable_id, "week_start": week})
    now = clock.now()
    status_ = rules.measurable_status(score.value if score else None, services.goal_of(x), week, rules.current_week(now))
    existing_q = select(m.Issue).where(
        m.Issue.source_measurable_id == measurable_id, m.Issue.source_week_start == week, m.Issue.solved_at.is_(None)
    )
    if status_ != "off_track":
        existing = db.scalars(existing_q).first()
        if existing:
            return services.issue_json(existing)
        raise HTTPException(status.HTTP_409_CONFLICT, "Only off-track scores can become Issues")
    inserted = db.scalar(
        insert(m.Issue)
        .values(
            id=new_id("i"),
            team_id=access.team.id,
            title=rules.issue_title_for(x.name, week),
            owner_id=access.user.id,
            priority=None,
            created_at=now,
            source_measurable_id=measurable_id,
            source_week_start=week,
        )
        .on_conflict_do_nothing(
            index_elements=["source_measurable_id", "source_week_start"],
            index_where=text("solved_at IS NULL AND source_measurable_id IS NOT NULL"),
        )
        .returning(m.Issue.id)
    )
    db.commit()
    issue = db.scalars(existing_q).one()
    if inserted:
        response.status_code = status.HTTP_201_CREATED
        notify(bg, access.team.id, "issues", "scorecard")
    return services.issue_json(issue)


# Issues


@router.get("/teams/{team_id}/issues")
def issues(
    state: Literal["open", "solved"] = "open", access: TeamAccess = Depends(team_access), db: Session = Depends(get_db)
):
    """Open Issues come back in Issue order (priority 5..1, then none; oldest first)."""
    rows = services.open_issues(db, access.team.id) if state == "open" else services.solved_issues(db, access.team.id)
    return [services.issue_json(i) for i in rows]


class IssueIn(BaseModel):
    title: Title
    priority: Priority = None


@router.post("/teams/{team_id}/issues", status_code=status.HTTP_201_CREATED)
def create_issue(body: IssueIn, bg: BackgroundTasks, access: TeamAccess = Depends(team_writer), db: Session = Depends(get_db)):
    issue = m.Issue(
        id=new_id("i"), team_id=access.team.id, title=body.title, owner_id=access.user.id, priority=body.priority, created_at=clock.now()
    )
    db.add(issue)
    db.commit()
    notify(bg, access.team.id, "issues")
    return services.issue_json(issue)


def team_issue(db: Session, access: TeamAccess, issue_id: str, lock: bool = False) -> m.Issue:
    q = select(m.Issue).where(m.Issue.id == issue_id, m.Issue.team_id == access.team.id)
    issue = db.scalars(q.with_for_update() if lock else q).first()
    if issue is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Issue not found")
    return issue


class IssuePatch(BaseModel):
    priority: Priority = None


@router.patch("/teams/{team_id}/issues/{issue_id}")
def set_priority(
    issue_id: str, body: IssuePatch, bg: BackgroundTasks, access: TeamAccess = Depends(team_writer), db: Session = Depends(get_db)
):
    issue = team_issue(db, access, issue_id, lock=True)
    if issue.solved_at:
        raise HTTPException(status.HTTP_409_CONFLICT, "Issue is already solved")
    issue.priority = body.priority
    db.commit()
    notify(bg, access.team.id, "issues")
    return services.issue_json(issue)


class SolveIn(BaseModel):
    note: Note


@router.post("/teams/{team_id}/issues/{issue_id}/solve")
def solve_issue(
    issue_id: str, body: SolveIn, bg: BackgroundTasks, access: TeamAccess = Depends(team_writer), db: Session = Depends(get_db)
):
    issue = team_issue(db, access, issue_id, lock=True)
    if issue.solved_at:
        raise HTTPException(status.HTTP_409_CONFLICT, "Issue is already solved")
    issue.solved_at, issue.resolution_note = clock.now(), body.note
    db.commit()
    notify(bg, access.team.id, "issues", "scorecard", "meeting")
    return services.issue_json(issue)


class TodoIn(BaseModel):
    title: Title
    owner_id: str = Field(min_length=1, max_length=64)


@router.post("/teams/{team_id}/issues/{issue_id}/todos", status_code=status.HTTP_201_CREATED)
def add_todo(
    issue_id: str, body: TodoIn, bg: BackgroundTasks, access: TeamAccess = Depends(team_writer), db: Session = Depends(get_db)
):
    """Follow-up To-Do linked to the Issue, due in 7 days (company calendar)."""
    team_issue(db, access, issue_id)
    owner = db.get(m.User, body.owner_id)
    is_member = db.get(m.Membership, {"user_id": body.owner_id, "team_id": access.team.id}) is not None
    if owner is None or owner.role == "observer" or not is_member:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Owner must be an Admin or Team Member of this team")
    now = clock.now()
    todo = m.Todo(
        id=new_id("t"),
        team_id=access.team.id,
        title=body.title,
        owner_id=owner.id,
        due_date=rules.local_date(now) + timedelta(days=7),
        source_issue_id=issue_id,
        created_at=now,
    )
    db.add(todo)
    db.commit()
    notify(bg, access.team.id, "todos", "meeting")
    return services.todo_json(todo, rules.local_date(now))


# To-Dos


@router.get("/teams/{team_id}/todos")
def todos(access: TeamAccess = Depends(team_access), db: Session = Depends(get_db)):
    return services.todo_list(db, access.team.id, clock.now())


class TodoPatch(BaseModel):
    done: bool


@router.patch("/teams/{team_id}/todos/{todo_id}")
def set_done(
    todo_id: str, body: TodoPatch, bg: BackgroundTasks, access: TeamAccess = Depends(team_writer), db: Session = Depends(get_db)
):
    """Mark done or undo. Re-marking a done To-Do keeps its original done time."""
    todo = db.scalars(select(m.Todo).where(m.Todo.id == todo_id, m.Todo.team_id == access.team.id).with_for_update()).first()
    if todo is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "To-Do not found")
    now = clock.now()
    todo.done_at = (todo.done_at or now) if body.done else None
    db.commit()
    notify(bg, access.team.id, "todos")
    return services.todo_json(todo, rules.local_date(now))


# Rocks (read-only)


@router.get("/teams/{team_id}/rocks")
def rocks(access: TeamAccess = Depends(team_access), db: Session = Depends(get_db)):
    return services.rocks(db, access.team.id, clock.now())
