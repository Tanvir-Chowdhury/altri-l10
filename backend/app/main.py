from __future__ import annotations

from fastapi import Depends, FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import config
from . import models as m
from .api import meetings, teams
from .auth import make_token
from .db import get_db

app = FastAPI(
    title="Altri L10 API",
    version="1.0.0",
    description=(
        "REST API for Scorecard, Issues, To-Dos, Rocks and Level 10 Meetings. "
        "Authenticate with POST /api/auth/login, then send `Authorization: Bearer <token>`. "
        "Real-time invalidations stream over `WS /api/teams/{team_id}/ws?token=<token>`."
    ),
)
app.add_middleware(
    CORSMiddleware, allow_origins=config.CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"], allow_credentials=False
)


class LoginIn(BaseModel):
    user_id: str = Field(min_length=1, max_length=64)


@app.get("/api/health", tags=["auth"])
def health():
    return {"ok": True, "now": config.iso(config.clock.now())}


@app.get("/api/auth/users", tags=["auth"])
def users(db: Session = Depends(get_db)):
    """Seeded users for the sign-in switcher, with the teams they belong to."""
    teams: dict[str, list[dict]] = {}
    for user_id, team_id, team_name in db.execute(
        select(m.Membership.user_id, m.Team.id, m.Team.name).join(m.Team).order_by(m.Team.name)
    ):
        teams.setdefault(user_id, []).append({"id": team_id, "name": team_name})
    return [
        {"id": u.id, "name": u.name, "email": u.email, "role": u.role, "teams": teams.get(u.id, [])}
        for u in db.scalars(select(m.User).order_by(m.User.id))
    ]


@app.post("/api/auth/login", tags=["auth"])
def login(body: LoginIn, db: Session = Depends(get_db)):
    user = db.get(m.User, body.user_id)
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Unknown user")
    return {"token": make_token(user.id), "user": {"id": user.id, "name": user.name, "email": user.email, "role": user.role}}


app.include_router(teams.router)
app.include_router(meetings.router)
