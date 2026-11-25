"""Business rules from spec section 2.6.

Pure functions over plain values: no database, no clock. The API, the rules
report and the tests all call these, so there is exactly one implementation
of every rule.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Iterable, Literal, Optional
from zoneinfo import ZoneInfo

COMPANY_TZ = ZoneInfo("America/Chicago")
SCORECARD_WEEKS = 13
TODO_TARGET = Decimal("0.9")

Status = Literal["on_track", "off_track", "pending"]
RockStatus = Literal["on_track", "off_track", "complete"]


# Time: weeks run Monday 00:00:00 to Sunday 23:59:59 in company time.


def local_date(ts: datetime, tz: ZoneInfo = COMPANY_TZ) -> date:
    """Calendar date of a UTC instant in company time."""
    return ts.astimezone(tz).date()


def week_start_of(d: date) -> date:
    """Monday of the week that contains d."""
    return d - timedelta(days=d.weekday())


def current_week(now: datetime, tz: ZoneInfo = COMPANY_TZ) -> date:
    return week_start_of(local_date(now, tz))


def last_closed_week(now: datetime, tz: ZoneInfo = COMPANY_TZ) -> date:
    """The full week before the current one."""
    return current_week(now, tz) - timedelta(weeks=1)


def scorecard_weeks(now: datetime, tz: ZoneInfo = COMPANY_TZ) -> list[date]:
    """The 13 weeks ending with the current week, oldest first."""
    cur = current_week(now, tz)
    return [cur - timedelta(weeks=i) for i in range(SCORECARD_WEEKS - 1, -1, -1)]


def week_end_utc(week_start: date, tz: ZoneInfo = COMPANY_TZ) -> datetime:
    """First instant after the week (next Monday 00:00 local), as an aware datetime.

    Using the exclusive bound keeps Sunday 23:59:59.999 inside the week and
    handles the DST change correctly, because the local midnight is converted
    to UTC with the offset in force on that day.
    """
    return datetime.combine(week_start + timedelta(weeks=1), time.min, tzinfo=tz)


def quarter_of(d: date) -> str:
    return f"{d.year}-Q{(d.month - 1) // 3 + 1}"


# Rounding: half up, never banker's rounding.


def percent_half_up(numerator: int, denominator: int) -> int:
    return int((Decimal(numerator) * 100 / Decimal(denominator)).quantize(Decimal(1), ROUND_HALF_UP))


def one_decimal_half_up(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.1"), ROUND_HALF_UP)


# Measurable status


@dataclass(frozen=True)
class Goal:
    type: Literal["at_least", "at_most", "between", "exactly"]
    value: Optional[Decimal] = None
    min: Optional[Decimal] = None
    max: Optional[Decimal] = None


def meets_goal(score: Decimal, goal: Goal) -> bool:
    """Boundaries are on track for every goal type."""
    if goal.type == "at_least":
        return score >= goal.value
    if goal.type == "at_most":
        return score <= goal.value
    if goal.type == "between":
        return goal.min <= score <= goal.max
    if goal.type == "exactly":
        return score == goal.value
    raise ValueError(f"unknown goal type {goal.type}")


def measurable_status(score: Optional[Decimal], goal: Goal, week: date, now_week: date) -> Status:
    """A closed week with no score is off track; the current week with no score is pending."""
    if score is None:
        return "pending" if week >= now_week else "off_track"
    return "on_track" if meets_goal(score, goal) else "off_track"


# To-Do completion rate


@dataclass(frozen=True)
class TodoFacts:
    id: str
    due_date: date
    done_at: Optional[datetime]


def todo_completion(todos: Iterable[TodoFacts], week: date, tz: ZoneInfo = COMPANY_TZ) -> Optional[dict]:
    """Done by the end of the week / due that week. None when nothing is due.

    A To-Do done after its due week counts as not done. meets_target compares
    the exact ratio with 90%, not the rounded percent.
    """
    week_end = week_end_utc(week, tz)
    due = [t for t in todos if week <= t.due_date < week + timedelta(weeks=1)]
    if not due:
        return None
    done = sum(1 for t in due if t.done_at is not None and t.done_at < week_end)
    return {
        "due": len(due),
        "done": done,
        "rate_percent": percent_half_up(done, len(due)),
        "meets_target": Decimal(done) / Decimal(len(due)) >= TODO_TARGET,
    }


def is_overdue(due_date: date, done_at: Optional[datetime], today: date) -> bool:
    """Not done and due before today. Due today is not overdue."""
    return done_at is None and due_date < today


# Rocks


@dataclass(frozen=True)
class MilestoneFacts:
    due_date: date
    done: bool


def rock_status(seeded: str, milestones: Iterable[MilestoneFacts], today: date) -> RockStatus:
    """Complete wins; then seeded off-track or any unfinished Milestone past due."""
    if seeded == "complete":
        return "complete"
    if seeded == "off_track":
        return "off_track"
    if any(not m.done and m.due_date < today for m in milestones):
        return "off_track"
    return "on_track"


def rock_progress(seeded: str, milestones: list[MilestoneFacts]) -> int:
    """Completed / total Milestones; with none, 0% or 100% once Complete."""
    if not milestones:
        return 100 if seeded == "complete" else 0
    return percent_half_up(sum(1 for m in milestones if m.done), len(milestones))


# Issues


def issue_sort_key(priority: Optional[int], created_at: datetime, issue_id: str) -> tuple:
    """Priority 5 first down to 1, no priority last; oldest first within a priority.

    The id is a final tiebreak so the order is total and stable.
    """
    return (-(priority or 0), created_at, issue_id)


# Meetings


def meeting_rating(ratings: Iterable[int]) -> Optional[Decimal]:
    """Average of submitted ratings to one decimal; None when no one rated."""
    values = list(ratings)
    if not values:
        return None
    return one_decimal_half_up(Decimal(sum(values)) / Decimal(len(values)))


def issue_title_for(measurable_name: str, week: date) -> str:
    """Matches the seed's convention: 'New deals closed, week of Nov 2'."""
    return f"{measurable_name}, week of {week.strftime('%b')} {week.day}"
