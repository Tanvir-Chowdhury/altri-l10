"""Every rule in spec 2.6, each with at least one boundary case, plus the golden rules report."""

from __future__ import annotations

import json
from datetime import date, datetime, timezone
from decimal import Decimal as D
from pathlib import Path

import pytest

from app import rules
from app.config import DEFAULT_NOW, parse_now
from app.services import rules_report

NOW = parse_now(DEFAULT_NOW)
UTC = timezone.utc


# Time and weeks


def test_week_boundaries_are_company_time():
    # Sunday 23:59 Chicago is still the old week; Monday 00:00 Chicago is the new one.
    assert rules.current_week(datetime(2026, 11, 9, 5, 59, tzinfo=UTC)) == date(2026, 11, 2)
    assert rules.current_week(datetime(2026, 11, 9, 6, 0, tzinfo=UTC)) == date(2026, 11, 9)


def test_week_boundary_across_dst_change():
    # DST ends Nov 1 2026: the week of Oct 26 ends at Nov 2 00:00 CST = 06:00 UTC.
    assert rules.week_end_utc(date(2026, 10, 26)).astimezone(UTC) == datetime(2026, 11, 2, 6, tzinfo=UTC)
    assert rules.week_end_utc(date(2026, 10, 19)).astimezone(UTC) == datetime(2026, 10, 26, 5, tzinfo=UTC)


def test_scorecard_has_13_weeks_ending_with_current():
    weeks = rules.scorecard_weeks(NOW)
    assert len(weeks) == 13 and weeks[0] == date(2026, 8, 17) and weeks[-1] == date(2026, 11, 9)
    assert rules.last_closed_week(NOW) == date(2026, 11, 2)


def test_round_half_up():
    assert rules.percent_half_up(1, 8) == 13  # 12.5 -> 13, not banker's 12
    assert rules.one_decimal_half_up(D("8.25")) == D("8.3")


# Measurable status


@pytest.mark.parametrize(
    "goal,score,expected",
    [
        (rules.Goal("at_least", D(10)), D(10), True),
        (rules.Goal("at_least", D(10)), D("9.99"), False),
        (rules.Goal("at_most", D(3)), D("3.0"), True),
        (rules.Goal("at_most", D(3)), D("3.01"), False),
        (rules.Goal("between", min=D(2), max=D(4)), D(2), True),
        (rules.Goal("between", min=D(2), max=D(4)), D(4), True),
        (rules.Goal("between", min=D(2), max=D(4)), D("4.1"), False),
        (rules.Goal("between", min=D(2), max=D(4)), D("1.9"), False),
        (rules.Goal("exactly", D(1)), D(1), True),
        (rules.Goal("exactly", D(1)), D(2), False),
    ],
)
def test_goal_boundaries_are_on_track(goal, score, expected):
    assert rules.meets_goal(score, goal) is expected


def test_missing_score_closed_week_off_track_current_week_pending():
    goal = rules.Goal("at_least", D(1))
    cur = date(2026, 11, 9)
    assert rules.measurable_status(None, goal, date(2026, 11, 2), cur) == "off_track"
    assert rules.measurable_status(None, goal, cur, cur) == "pending"
    assert rules.measurable_status(D(5), goal, cur, cur) == "on_track"


# To-Do completion


def todo(due, done_at=None, i="t"):
    return rules.TodoFacts(i, due, done_at)


def test_completion_exactly_90_percent_meets_target():
    week = date(2026, 11, 2)
    done = [todo(date(2026, 11, 3), datetime(2026, 11, 3, tzinfo=UTC)) for _ in range(9)]
    r = rules.todo_completion(done + [todo(date(2026, 11, 4))], week)
    assert r == {"due": 10, "done": 9, "rate_percent": 90, "meets_target": True}


def test_completion_just_under_target():
    week = date(2026, 11, 2)
    r = rules.todo_completion([todo(date(2026, 11, 3), datetime(2026, 11, 3, tzinfo=UTC))] * 8 + [todo(date(2026, 11, 4))], week)
    assert r["rate_percent"] == 89 and r["meets_target"] is False


def test_done_after_due_week_counts_as_not_done():
    week = date(2026, 11, 2)
    in_time = todo(date(2026, 11, 6), datetime(2026, 11, 9, 5, 59, tzinfo=UTC))  # Sun 23:59 Chicago
    late = todo(date(2026, 11, 8), datetime(2026, 11, 9, 6, 1, tzinfo=UTC))  # Mon 00:01 Chicago
    assert rules.todo_completion([in_time, late], week) == {"due": 2, "done": 1, "rate_percent": 50, "meets_target": False}


def test_zero_due_means_no_rate():
    assert rules.todo_completion([todo(date(2026, 11, 20))], date(2026, 11, 2)) is None


def test_overdue_is_before_today_not_today():
    today = date(2026, 11, 11)
    assert rules.is_overdue(date(2026, 11, 10), None, today)
    assert not rules.is_overdue(date(2026, 11, 11), None, today)
    assert not rules.is_overdue(date(2026, 11, 1), datetime(2026, 11, 12, tzinfo=UTC), today)


# Rocks


def ms(due, done=False):
    return rules.MilestoneFacts(due, done)


def test_rock_milestone_due_today_is_not_past_due():
    today = date(2026, 11, 11)
    assert rules.rock_status("on_track", [ms(today)], today) == "on_track"
    assert rules.rock_status("on_track", [ms(date(2026, 11, 10))], today) == "off_track"
    assert rules.rock_status("on_track", [ms(date(2026, 11, 10), done=True)], today) == "on_track"


def test_rock_seeded_status_wins_and_complete_beats_past_due():
    today = date(2026, 11, 11)
    assert rules.rock_status("complete", [ms(date(2026, 1, 1))], today) == "complete"
    assert rules.rock_status("off_track", [], today) == "off_track"
    assert rules.rock_status("on_track", [], today) == "on_track"


def test_rock_progress():
    assert rules.rock_progress("on_track", [ms(date.today(), True)] + [ms(date.today())] * 7) == 13  # 12.5%
    assert rules.rock_progress("on_track", []) == 0
    assert rules.rock_progress("complete", []) == 100


# Issues


def test_issue_order_priority_then_age_none_last():
    t = lambda h: datetime(2026, 11, 1, h, tzinfo=UTC)  # noqa: E731
    issues = [("a", None, t(1)), ("b", 1, t(2)), ("c", 5, t(3)), ("d", 5, t(1))]
    ordered = sorted(issues, key=lambda x: rules.issue_sort_key(x[1], x[2], x[0]))
    assert [x[0] for x in ordered] == ["d", "c", "b", "a"]


# Meetings


def test_meeting_rating():
    assert rules.meeting_rating([8, 9, 8, 8]) == D("8.3")  # 8.25 rounds half up
    assert rules.meeting_rating([]) is None
    assert rules.meeting_rating([7]) == D("7.0")


# Whole report against the seed


def test_rules_report_matches_committed_file(db):
    committed = Path(__file__).resolve().parents[2] / "rules_report.json"
    assert rules_report(db, NOW) == json.loads(committed.read_text())


def test_rules_report_key_values(db):
    lead = rules_report(db, NOW)["teams"]["team_lead"]
    assert lead["todo_completion"]["2026-11-02"] == {"due": 10, "done": 9, "rate_percent": 90, "meets_target": True}
    assert lead["overdue_todos"] == ["t12", "t31"]
    assert lead["rocks"]["r1"] == {"status": "on_track", "progress_percent": 33}
    assert lead["rocks"]["r2"] == {"status": "off_track", "progress_percent": 13}
    assert lead["issue_order"] == ["i2", "i1", "i5", "i3", "i4"]
    assert lead["meetings"]["mt2"]["rating"] == 8.3
    assert lead["measurable_status"]["m5"]["2026-11-02"] == "off_track"
    assert lead["measurable_status"]["m5"]["2026-11-09"] == "on_track"
