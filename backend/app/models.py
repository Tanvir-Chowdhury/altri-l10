"""Database schema. Constraints live here so Postgres rejects bad data, not only the app."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    PrimaryKeyConstraint,
    SmallInteger,
    String,
    Text,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base

TS = DateTime(timezone=True)
ID = String(64)


def nonblank(col: str) -> CheckConstraint:
    return CheckConstraint(f"length(btrim({col})) > 0", name=f"{col}_not_blank")


class Company(Base):
    __tablename__ = "companies"
    id: Mapped[str] = mapped_column(ID, primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    timezone: Mapped[str] = mapped_column(Text)


class User(Base):
    __tablename__ = "users"
    __table_args__ = (CheckConstraint("role IN ('admin','team_member','observer')", name="role_valid"),)
    id: Mapped[str] = mapped_column(ID, primary_key=True)
    company_id: Mapped[str] = mapped_column(ForeignKey("companies.id"))
    name: Mapped[str] = mapped_column(Text)
    email: Mapped[str] = mapped_column(Text, unique=True)
    role: Mapped[str] = mapped_column(String(16))


class Team(Base):
    __tablename__ = "teams"
    id: Mapped[str] = mapped_column(ID, primary_key=True)
    company_id: Mapped[str] = mapped_column(ForeignKey("companies.id"))
    name: Mapped[str] = mapped_column(Text)


class Membership(Base):
    __tablename__ = "memberships"
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), primary_key=True)
    team_id: Mapped[str] = mapped_column(ForeignKey("teams.id"), primary_key=True)


class Measurable(Base):
    __tablename__ = "measurables"
    __table_args__ = (
        CheckConstraint(
            "(goal_type IN ('at_least','at_most','exactly') AND goal_value IS NOT NULL AND goal_min IS NULL AND goal_max IS NULL)"
            " OR (goal_type = 'between' AND goal_value IS NULL AND goal_min IS NOT NULL AND goal_max IS NOT NULL AND goal_min <= goal_max)",
            name="goal_shape",
        ),
    )
    id: Mapped[str] = mapped_column(ID, primary_key=True)
    team_id: Mapped[str] = mapped_column(ForeignKey("teams.id"), index=True)
    name: Mapped[str] = mapped_column(Text)
    owner_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    unit: Mapped[str] = mapped_column(Text)
    goal_type: Mapped[str] = mapped_column(String(16))
    goal_value: Mapped[Optional[Decimal]] = mapped_column(Numeric)
    goal_min: Mapped[Optional[Decimal]] = mapped_column(Numeric)
    goal_max: Mapped[Optional[Decimal]] = mapped_column(Numeric)
    position: Mapped[int] = mapped_column(Integer, default=0)


class Score(Base):
    """One score per Measurable per week, keyed by the week's Monday in company time."""

    __tablename__ = "scores"
    __table_args__ = (
        PrimaryKeyConstraint("measurable_id", "week_start"),
        CheckConstraint("extract(isodow from week_start) = 1", name="week_start_is_monday"),
    )
    measurable_id: Mapped[str] = mapped_column(ForeignKey("measurables.id", ondelete="CASCADE"))
    week_start: Mapped[date] = mapped_column(Date)
    value: Mapped[Decimal] = mapped_column(Numeric)
    updated_at: Mapped[Optional[datetime]] = mapped_column(TS)
    updated_by: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id"))


class Rock(Base):
    __tablename__ = "rocks"
    __table_args__ = (
        CheckConstraint("status IN ('on_track','off_track','complete')", name="status_valid"),
        CheckConstraint("quarter ~ '^[0-9]{4}-Q[1-4]$'", name="quarter_format"),
    )
    id: Mapped[str] = mapped_column(ID, primary_key=True)
    team_id: Mapped[str] = mapped_column(ForeignKey("teams.id"), index=True)
    title: Mapped[str] = mapped_column(Text)
    owner_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    quarter: Mapped[str] = mapped_column(String(7))
    status: Mapped[str] = mapped_column(String(16))


class Milestone(Base):
    __tablename__ = "milestones"
    id: Mapped[str] = mapped_column(ID, primary_key=True)
    rock_id: Mapped[str] = mapped_column(ForeignKey("rocks.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(Text)
    due_date: Mapped[date] = mapped_column(Date)
    done: Mapped[bool] = mapped_column(Boolean, default=False)


class Issue(Base):
    """An Issue may come from a Measurable's week (source_measurable_id + source_week_start)."""

    __tablename__ = "issues"
    __table_args__ = (
        nonblank("title"),
        CheckConstraint("priority BETWEEN 1 AND 5", name="priority_range"),
        CheckConstraint(
            "(solved_at IS NULL AND resolution_note IS NULL)"
            " OR (solved_at IS NOT NULL AND resolution_note IS NOT NULL AND length(btrim(resolution_note)) > 0)",
            name="solved_has_note",
        ),
        CheckConstraint(
            "(source_measurable_id IS NULL) = (source_week_start IS NULL)", name="source_complete"
        ),
        CheckConstraint(
            "source_week_start IS NULL OR extract(isodow from source_week_start) = 1",
            name="source_week_is_monday",
        ),
        # The no-duplicates rule, enforced by Postgres: one unsolved Issue per Measurable week.
        Index(
            "uq_issue_unsolved_source",
            "source_measurable_id",
            "source_week_start",
            unique=True,
            postgresql_where=text("solved_at IS NULL AND source_measurable_id IS NOT NULL"),
        ),
        Index("ix_issues_team_open", "team_id", "solved_at"),
    )
    id: Mapped[str] = mapped_column(ID, primary_key=True)
    team_id: Mapped[str] = mapped_column(ForeignKey("teams.id"))
    title: Mapped[str] = mapped_column(Text)
    owner_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    priority: Mapped[Optional[int]] = mapped_column(SmallInteger)
    created_at: Mapped[datetime] = mapped_column(TS)
    solved_at: Mapped[Optional[datetime]] = mapped_column(TS)
    resolution_note: Mapped[Optional[str]] = mapped_column(Text)
    source_measurable_id: Mapped[Optional[str]] = mapped_column(ForeignKey("measurables.id"))
    source_week_start: Mapped[Optional[date]] = mapped_column(Date)


class Todo(Base):
    __tablename__ = "todos"
    __table_args__ = (nonblank("title"), Index("ix_todos_team_due", "team_id", "due_date"))
    id: Mapped[str] = mapped_column(ID, primary_key=True)
    team_id: Mapped[str] = mapped_column(ForeignKey("teams.id"))
    title: Mapped[str] = mapped_column(Text)
    owner_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    due_date: Mapped[date] = mapped_column(Date)
    done_at: Mapped[Optional[datetime]] = mapped_column(TS)
    source_issue_id: Mapped[Optional[str]] = mapped_column(ForeignKey("issues.id"), index=True)
    created_at: Mapped[datetime] = mapped_column(TS)


class Meeting(Base):
    """A Level 10 Meeting. The server owns section and timer state in this row."""

    __tablename__ = "meetings"
    __table_args__ = (
        CheckConstraint("section IN ('scorecard','ids','conclude')", name="section_valid"),
        CheckConstraint("ended_at IS NULL OR ended_at >= started_at", name="ends_after_start"),
        # One active meeting per team.
        Index("uq_meeting_active_team", "team_id", unique=True, postgresql_where=text("ended_at IS NULL")),
    )
    id: Mapped[str] = mapped_column(ID, primary_key=True)
    team_id: Mapped[str] = mapped_column(ForeignKey("teams.id"), index=True)
    facilitator_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    started_at: Mapped[datetime] = mapped_column(TS)
    ended_at: Mapped[Optional[datetime]] = mapped_column(TS)
    section: Mapped[str] = mapped_column(String(16), default="scorecard")
    section_started_at: Mapped[datetime] = mapped_column(TS)


class MeetingAttendee(Base):
    __tablename__ = "meeting_attendees"
    meeting_id: Mapped[str] = mapped_column(ForeignKey("meetings.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), primary_key=True)


class MeetingRating(Base):
    __tablename__ = "meeting_ratings"
    __table_args__ = (
        CheckConstraint("rating BETWEEN 1 AND 10", name="rating_range"),
        # Only attendees can rate.
        ForeignKeyConstraint(
            ["meeting_id", "user_id"],
            ["meeting_attendees.meeting_id", "meeting_attendees.user_id"],
            ondelete="CASCADE",
        ),
    )
    meeting_id: Mapped[str] = mapped_column(ID, primary_key=True)
    user_id: Mapped[str] = mapped_column(ID, primary_key=True)
    rating: Mapped[int] = mapped_column(SmallInteger)
