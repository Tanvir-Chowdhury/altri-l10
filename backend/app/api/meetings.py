"""Level 10 Meeting API and the team WebSocket.

The meetings row is the single owner of meeting state (section and the time
the section started). Clients render the timer from section_started_at and
server_now; nothing advances on its own, so an overrun section shows as over
time until the facilitator moves on.
"""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import models as m
from .. import rules, services
from ..auth import TeamAccess, check_team, team_access, team_writer, user_from_token
from ..config import clock, iso
from ..db import SessionLocal, get_db
from ..realtime import hub

router = APIRouter(prefix="/api/teams/{team_id}", tags=["meetings"])

SECTIONS = [
    {"key": "scorecard", "label": "Scorecard", "minutes": 5},
    {"key": "ids", "label": "IDS", "minutes": 60},
    {"key": "conclude", "label": "Conclude", "minutes": 10},
]
ORDER = [s["key"] for s in SECTIONS]


def state(db: Session, mt: m.Meeting) -> dict:
    attendees = sorted(db.scalars(select(m.MeetingAttendee.user_id).where(m.MeetingAttendee.meeting_id == mt.id)))
    ratings = {r.user_id: r.rating for r in db.scalars(select(m.MeetingRating).where(m.MeetingRating.meeting_id == mt.id))}
    avg = rules.meeting_rating(ratings.values())
    new_todos = db.scalars(
        select(m.Todo).where(m.Todo.team_id == mt.team_id, m.Todo.created_at >= mt.started_at, *(
            [m.Todo.created_at <= mt.ended_at] if mt.ended_at else []
        )).order_by(m.Todo.created_at)
    )
    today = rules.local_date(clock.now())
    return {
        "id": mt.id,
        "team_id": mt.team_id,
        "facilitator_id": mt.facilitator_id,
        "started_at": iso(mt.started_at),
        "ended_at": iso(mt.ended_at),
        "section": mt.section,
        "section_started_at": iso(mt.section_started_at),
        "sections": SECTIONS,
        "scorecard_week": rules.last_closed_week(mt.started_at).isoformat(),
        "attendee_ids": attendees,
        "ratings": ratings,
        "rating": None if avg is None else float(avg),
        "new_todos": [services.todo_json(t, today) for t in new_todos],
        "server_now": iso(clock.now()),
    }


def get_meeting(db: Session, access: TeamAccess, meeting_id: str, lock: bool = False) -> m.Meeting:
    q = select(m.Meeting).where(m.Meeting.id == meeting_id, m.Meeting.team_id == access.team.id)
    mt = db.scalars(q.with_for_update() if lock else q).first()
    if mt is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Meeting not found")
    return mt


def require_active(mt: m.Meeting) -> None:
    if mt.ended_at is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Meeting has ended")


def require_facilitator(mt: m.Meeting, access: TeamAccess) -> None:
    if mt.facilitator_id != access.user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the facilitator can do that")


def add_attendee(db: Session, meeting_id: str, user_id: str) -> None:
    db.execute(insert(m.MeetingAttendee).values(meeting_id=meeting_id, user_id=user_id).on_conflict_do_nothing())


def changed(bg: BackgroundTasks, team_id: str) -> None:
    bg.add_task(hub.publish, team_id, "meeting")


@router.get("/meetings/active")
def active(access: TeamAccess = Depends(team_access), db: Session = Depends(get_db)):
    mt = db.scalars(select(m.Meeting).where(m.Meeting.team_id == access.team.id, m.Meeting.ended_at.is_(None))).first()
    return {"meeting": state(db, mt) if mt else None, "server_now": iso(clock.now())}


@router.post("/meetings", status_code=status.HTTP_201_CREATED)
def start(bg: BackgroundTasks, access: TeamAccess = Depends(team_writer), db: Session = Depends(get_db)):
    """Start the team's meeting; the starter facilitates. One active meeting per team (unique index)."""
    now = clock.now()
    mt = m.Meeting(
        id=f"mt_{uuid.uuid4().hex[:10]}",
        team_id=access.team.id,
        facilitator_id=access.user.id,
        started_at=now,
        section="scorecard",
        section_started_at=now,
    )
    db.add(mt)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "This team already has an active meeting")
    add_attendee(db, mt.id, access.user.id)
    db.commit()
    changed(bg, access.team.id)
    return state(db, mt)


@router.get("/meetings")
def ended(access: TeamAccess = Depends(team_access), db: Session = Depends(get_db)):
    """Ended meetings with their summaries (no history page in the UI; the API serves them)."""
    return [
        {"id": mt.id, "started_at": iso(mt.started_at), "ended_at": iso(mt.ended_at), **services.meeting_summary(db, mt)}
        for mt in services.ended_meetings(db, access.team.id)
    ]


@router.get("/meetings/{meeting_id}")
def get(meeting_id: str, access: TeamAccess = Depends(team_access), db: Session = Depends(get_db)):
    return state(db, get_meeting(db, access, meeting_id))


@router.get("/meetings/{meeting_id}/summary")
def summary(meeting_id: str, access: TeamAccess = Depends(team_access), db: Session = Depends(get_db)):
    mt = get_meeting(db, access, meeting_id)
    if mt.ended_at is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Meeting has not ended")
    return {"id": mt.id, "started_at": iso(mt.started_at), "ended_at": iso(mt.ended_at), **services.meeting_summary(db, mt)}


@router.post("/meetings/{meeting_id}/join")
def join(meeting_id: str, bg: BackgroundTasks, access: TeamAccess = Depends(team_access), db: Session = Depends(get_db)):
    """Anyone who can read the team can join, Observers included."""
    mt = get_meeting(db, access, meeting_id)
    require_active(mt)
    add_attendee(db, mt.id, access.user.id)
    db.commit()
    changed(bg, access.team.id)
    return state(db, mt)


@router.post("/meetings/{meeting_id}/advance")
def advance(meeting_id: str, bg: BackgroundTasks, access: TeamAccess = Depends(team_writer), db: Session = Depends(get_db)):
    mt = get_meeting(db, access, meeting_id, lock=True)
    require_active(mt)
    require_facilitator(mt, access)
    i = ORDER.index(mt.section)
    if i == len(ORDER) - 1:
        raise HTTPException(status.HTTP_409_CONFLICT, "Conclude is the last section; end the meeting instead")
    mt.section, mt.section_started_at = ORDER[i + 1], clock.now()
    db.commit()
    changed(bg, access.team.id)
    return state(db, mt)


@router.post("/meetings/{meeting_id}/end")
def end(meeting_id: str, bg: BackgroundTasks, access: TeamAccess = Depends(team_writer), db: Session = Depends(get_db)):
    """The facilitator can end the meeting at any time."""
    mt = get_meeting(db, access, meeting_id, lock=True)
    require_active(mt)
    require_facilitator(mt, access)
    mt.ended_at = clock.now()
    db.commit()
    changed(bg, access.team.id)
    return state(db, mt)


class RatingIn(BaseModel):
    rating: Annotated[int, Field(ge=1, le=10)]


@router.put("/meetings/{meeting_id}/rating")
def rate(
    meeting_id: str, body: RatingIn, bg: BackgroundTasks, access: TeamAccess = Depends(team_writer), db: Session = Depends(get_db)
):
    """Attending Admins and Team Members rate 1-10 in Conclude, and can change it until the end."""
    mt = get_meeting(db, access, meeting_id, lock=True)
    require_active(mt)
    if mt.section != "conclude":
        raise HTTPException(status.HTTP_409_CONFLICT, "Ratings open in Conclude")
    if db.get(m.MeetingAttendee, {"meeting_id": mt.id, "user_id": access.user.id}) is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Join the meeting to rate it")
    stmt = insert(m.MeetingRating).values(meeting_id=mt.id, user_id=access.user.id, rating=body.rating)
    db.execute(stmt.on_conflict_do_update(index_elements=["meeting_id", "user_id"], set_={"rating": stmt.excluded.rating}))
    db.commit()
    changed(bg, access.team.id)
    return state(db, mt)


@router.websocket("/ws")
async def team_socket(websocket: WebSocket, team_id: str, token: str = Query(default="")):
    """Push channel for one team. Auth uses the same bearer token, passed as ?token=."""
    with SessionLocal() as db:
        try:
            check_team(db, user_from_token(db, token), team_id)
        except HTTPException:
            await websocket.close(code=4403)
            return
    await hub.connect(team_id, websocket)
    try:
        while True:
            # Answer pings so the client can tell a live socket from a silently dead one.
            if await websocket.receive_text() == "ping":
                await websocket.send_text("pong")
    except WebSocketDisconnect:
        hub.disconnect(team_id, websocket)
