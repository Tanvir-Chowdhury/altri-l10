"""Sign-in and authorization. Every role rule from spec 2.4 is checked here, on the server.

Sign-in is a seeded-user switcher (spec allows it): POST /api/auth/login with a
user id returns an HMAC-signed bearer token. There are no passwords.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import time
from dataclasses import dataclass

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import config
from . import models as m
from .db import get_db

TOKEN_TTL = 7 * 24 * 3600


def _sign(payload: str) -> str:
    return base64.urlsafe_b64encode(hmac.new(config.SECRET_KEY.encode(), payload.encode(), hashlib.sha256).digest()).decode().rstrip("=")


def make_token(user_id: str) -> str:
    payload = f"{user_id}.{int(time.time()) + TOKEN_TTL}"
    return f"{payload}.{_sign(payload)}"


def read_token(token: str) -> str | None:
    try:
        user_id, exp, sig = token.rsplit(".", 2)
    except ValueError:
        return None
    if not hmac.compare_digest(sig, _sign(f"{user_id}.{exp}")) or int(exp) < time.time():
        return None
    return user_id


def user_from_token(db: Session, token: str | None) -> m.User:
    user_id = read_token(token) if token else None
    user = db.get(m.User, user_id) if user_id else None
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in required")
    return user


def current_user(authorization: str | None = Header(default=None), db: Session = Depends(get_db)) -> m.User:
    token = authorization[7:] if authorization and authorization.lower().startswith("bearer ") else None
    return user_from_token(db, token)


@dataclass
class TeamAccess:
    user: m.User
    team: m.Team

    @property
    def can_write(self) -> bool:
        return self.user.role in ("admin", "team_member")

    def require_write(self) -> None:
        """Observers read and join meetings only."""
        if not self.can_write:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Observers have read-only access")


def team_ids_for(db: Session, user: m.User) -> list[str]:
    if user.role == "admin":
        return list(db.scalars(select(m.Team.id).order_by(m.Team.name)))
    return list(
        db.scalars(
            select(m.Team.id).join(m.Membership, m.Membership.team_id == m.Team.id).where(m.Membership.user_id == user.id).order_by(m.Team.name)
        )
    )


def check_team(db: Session, user: m.User, team_id: str) -> TeamAccess:
    """Admins reach every team; everyone else only their own. Unknown and forbidden look alike."""
    team = db.get(m.Team, team_id)
    allowed = team is not None and (
        user.role == "admin" or db.get(m.Membership, {"user_id": user.id, "team_id": team_id}) is not None
    )
    if not allowed:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You don't have access to this team")
    return TeamAccess(user, team)


def team_access(team_id: str, user: m.User = Depends(current_user), db: Session = Depends(get_db)) -> TeamAccess:
    return check_team(db, user, team_id)


def team_writer(access: TeamAccess = Depends(team_access)) -> TeamAccess:
    access.require_write()
    return access
