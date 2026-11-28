"""API tests: authorization, duplicates under concurrency, validation, meetings, DB constraints."""

from __future__ import annotations

import threading
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.main import app

from .conftest import login

MAKE_ISSUE = "/api/teams/team_lead/measurables/m3/scores/2026-11-02/issue"  # 4.5 vs 2-4: off track



def test_sign_in_list_includes_each_users_teams(client):
    users = {u["id"]: u for u in client.get("/api/auth/users").json()}
    assert "team_lead" in [t["id"] for t in users["u2"]["teams"]]
    assert all({"id", "name"} <= t.keys() for u in users.values() for t in u["teams"])


# Authorization


def test_team_member_cannot_read_other_team(client, as_user):
    h = as_user("u2")  # Leadership + Sales, not Operations
    for path in ["", "/scorecard", "/issues", "/todos", "/rocks", "/meetings", "/meetings/active"]:
        assert client.get(f"/api/teams/team_ops{path}", headers=h).status_code == 403, path
    # Guessed ids for unknown teams look the same as forbidden ones.
    assert client.get("/api/teams/team_nope/issues", headers=h).status_code == 403


def test_team_member_cannot_write_other_team(client, as_user):
    h = as_user("u2")
    assert client.post("/api/teams/team_ops/issues", json={"title": "x"}, headers=h).status_code == 403


def test_observer_writes_are_refused(client, as_user):
    h = as_user("u5")  # Observer on Leadership
    assert client.get("/api/teams/team_lead/issues", headers=h).status_code == 200
    refused = [
        client.post("/api/teams/team_lead/issues", json={"title": "x"}, headers=h),
        client.patch("/api/teams/team_lead/issues/i1", json={"priority": 1}, headers=h),
        client.post("/api/teams/team_lead/issues/i1/solve", json={"note": "n"}, headers=h),
        client.put("/api/teams/team_lead/measurables/m1/scores/2026-11-09", json={"value": 3}, headers=h),
        client.post(MAKE_ISSUE, headers=h),
        client.patch("/api/teams/team_lead/todos/t12", json={"done": True}, headers=h),
        client.post("/api/teams/team_lead/meetings", headers=h),
    ]
    assert [r.status_code for r in refused] == [403] * len(refused)


def test_admin_reaches_every_team(client, as_user):
    h = as_user("u1")
    assert [t["id"] for t in client.get("/api/me", headers=h).json()["teams"]] == ["team_lead", "team_ops", "team_sales"]
    assert client.get("/api/teams/team_ops/issues", headers=h).status_code == 200


def test_requests_without_valid_token_are_refused(client):
    assert client.get("/api/teams/team_lead/issues").status_code == 401
    assert client.get("/api/teams/team_lead/issues", headers={"Authorization": "Bearer u1.9999999999.forged"}).status_code == 401


def test_cross_team_resource_ids_are_not_reachable(client, as_user):
    h = as_user("u2")  # member of Sales; i9 belongs to Operations
    assert client.post("/api/teams/team_sales/issues/i9/solve", json={"note": "x"}, headers=h).status_code == 404


# Make it an Issue


def test_make_it_an_issue_creates_then_returns_existing(client, as_user):
    h = as_user("u3")
    first = client.post(MAKE_ISSUE, headers=h)
    again = client.post(MAKE_ISSUE, headers=as_user("u4"))
    assert first.status_code == 201 and again.status_code == 200
    assert first.json()["id"] == again.json()["id"]
    assert first.json()["title"] == "Avg first response, week of Nov 2"
    assert first.json()["owner_id"] == "u3"


def test_make_it_an_issue_returns_seeded_unsolved_issue(client, as_user):
    r = client.post("/api/teams/team_lead/measurables/m1/scores/2026-11-02/issue", headers=as_user("u3"))
    assert r.status_code == 200 and r.json()["id"] == "i5"


def test_make_it_an_issue_after_solve_creates_new(client, as_user):
    # i6 (m4, Oct 26) is solved, so a new Issue is allowed.
    r = client.post("/api/teams/team_lead/measurables/m4/scores/2026-10-26/issue", headers=as_user("u3"))
    assert r.status_code == 201 and r.json()["id"] != "i6"


def test_make_it_an_issue_rejects_on_track_cell(client, as_user):
    assert client.post("/api/teams/team_lead/measurables/m2/scores/2026-11-02/issue", headers=as_user("u3")).status_code == 409


def test_concurrent_make_it_an_issue_returns_one_issue(as_user, db):
    headers = [as_user(u) for u in ("u1", "u2", "u3", "u4")] * 4
    barrier = threading.Barrier(len(headers))

    def click(h):
        with TestClient(app) as c:
            barrier.wait()
            return c.post(MAKE_ISSUE, headers=h)

    with ThreadPoolExecutor(len(headers)) as pool:
        responses = list(pool.map(click, headers))
    assert {r.status_code for r in responses} <= {200, 201}
    assert sorted(r.status_code for r in responses).count(201) == 1
    assert len({r.json()["id"] for r in responses}) == 1
    count = db.execute(
        text("SELECT count(*) FROM issues WHERE source_measurable_id='m3' AND source_week_start='2026-11-02'")
    ).scalar()
    assert count == 1


# Validation and actions


@pytest.mark.parametrize("body", [{"title": ""}, {"title": "   "}, {"title": "x", "priority": 6}, {"title": "x", "priority": 0}, {}])
def test_issue_input_validated(client, as_user, body):
    assert client.post("/api/teams/team_lead/issues", json=body, headers=as_user("u2")).status_code == 422


def test_issue_lifecycle_and_order(client, as_user):
    h = as_user("u2")
    created = client.post("/api/teams/team_lead/issues", json={"title": "  New one  ", "priority": 5}, headers=h).json()
    assert created["title"] == "New one" and created["owner_id"] == "u2"
    order = [i["id"] for i in client.get("/api/teams/team_lead/issues", headers=h).json()]
    assert order[:3] == ["i2", "i1", created["id"]]  # priority 5, oldest first
    assert client.post(f"/api/teams/team_lead/issues/{created['id']}/solve", json={"note": " "}, headers=h).status_code == 422
    solved = client.post(f"/api/teams/team_lead/issues/{created['id']}/solve", json={"note": "Done"}, headers=h).json()
    assert solved["solved_at"] and solved["resolution_note"] == "Done"
    assert created["id"] in [i["id"] for i in client.get("/api/teams/team_lead/issues?state=solved", headers=h).json()]


def test_todo_from_issue_due_in_7_days_owner_must_be_writer_member(client, as_user):
    h = as_user("u2")
    ok = client.post("/api/teams/team_lead/issues/i1/todos", json={"title": "Follow up", "owner_id": "u3"}, headers=h)
    assert ok.status_code == 201
    assert ok.json()["due_date"] == "2026-11-18" and ok.json()["source_issue_id"] == "i1"
    for owner in ("u5", "u8"):  # observer; not on the team
        r = client.post("/api/teams/team_lead/issues/i1/todos", json={"title": "x", "owner_id": owner}, headers=h)
        assert r.status_code == 422


def test_todo_done_and_undo(client, as_user):
    h = as_user("u3")
    done = client.patch("/api/teams/team_lead/todos/t12", json={"done": True}, headers=h).json()
    assert done["done_at"] and not done["overdue"]
    undone = client.patch("/api/teams/team_lead/todos/t12", json={"done": False}, headers=h).json()
    assert undone["done_at"] is None and undone["overdue"]


def test_score_edit_last_save_wins_and_validation(client, as_user):
    path = "/api/teams/team_lead/measurables/m1/scores/2026-11-09"
    client.put(path, json={"value": 5}, headers=as_user("u2"))
    client.put(path, json={"value": 11}, headers=as_user("u3"))
    cells = client.get("/api/teams/team_lead/scorecard", headers=as_user("u2")).json()["measurables"][0]["cells"]
    assert cells[-1] == {"week_start": "2026-11-09", "value": 11, "status": "on_track", "issue_id": None}
    assert client.put("/api/teams/team_lead/measurables/m1/scores/2026-11-10", json={"value": 1}, headers=as_user("u2")).status_code == 422
    assert client.put("/api/teams/team_lead/measurables/m1/scores/2026-11-16", json={"value": 1}, headers=as_user("u2")).status_code == 422
    assert client.put(path, json={"value": "abc"}, headers=as_user("u2")).status_code == 422


# Meetings


def test_meeting_flow_and_roles(client, as_user):
    fac, mate, obs = as_user("u2"), as_user("u3"), as_user("u5")
    mt = client.post("/api/teams/team_lead/meetings", headers=fac).json()
    base = f"/api/teams/team_lead/meetings/{mt['id']}"
    assert client.post("/api/teams/team_lead/meetings", headers=mate).status_code == 409  # one active per team
    assert client.post(f"{base}/join", headers=obs).status_code == 200
    assert client.post(f"{base}/join", headers=mate).status_code == 200
    assert client.post(f"{base}/advance", headers=mate).status_code == 403  # only the facilitator
    assert client.put(f"{base}/rating", json={"rating": 8}, headers=fac).status_code == 409  # not in Conclude yet
    assert client.post(f"{base}/advance", headers=fac).json()["section"] == "ids"
    assert client.post(f"{base}/advance", headers=fac).json()["section"] == "conclude"
    assert client.post(f"{base}/advance", headers=fac).status_code == 409
    assert client.put(f"{base}/rating", json={"rating": 11}, headers=fac).status_code == 422
    assert client.put(f"{base}/rating", json={"rating": 7}, headers=obs).status_code == 403
    client.put(f"{base}/rating", json={"rating": 7}, headers=fac)
    client.put(f"{base}/rating", json={"rating": 8}, headers=fac)  # can change until the end
    client.put(f"{base}/rating", json={"rating": 9}, headers=mate)
    assert client.post(f"{base}/end", headers=mate).status_code == 403
    ended = client.post(f"{base}/end", headers=fac).json()
    assert ended["ended_at"] and ended["rating"] == 8.5
    summary = client.get(f"{base}/summary", headers=obs).json()
    assert summary["attendee_ids"] == ["u2", "u3", "u5"] and summary["scorecard_week"] == "2026-11-02"
    assert summary["measurable_status"]["m1"] == "off_track"


def test_seeded_meeting_summaries_via_api(client, as_user):
    s = client.get("/api/teams/team_lead/meetings/mt2/summary", headers=as_user("u5")).json()
    assert s["issues_solved"] == ["i6"] and s["todos_created"] == ["t30"] and s["rating"] == 8.3


def test_meeting_records_issues_solved_and_todos_created(client, as_user):
    from app.config import clock

    h = as_user("u2")
    mt = client.post("/api/teams/team_lead/meetings", headers=h).json()
    client.post("/api/teams/team_lead/issues/i3/solve", json={"note": "Rota fixed"}, headers=h)
    todo = client.post("/api/teams/team_lead/issues/i3/todos", json={"title": "Publish rota", "owner_id": "u4"}, headers=h).json()
    clock.set(clock.now().replace(minute=40))
    client.post(f"/api/teams/team_lead/meetings/{mt['id']}/end", headers=h)
    s = client.get(f"/api/teams/team_lead/meetings/{mt['id']}/summary", headers=h).json()
    assert s["issues_solved"] == ["i3"] and s["todos_created"] == [todo["id"]] and s["rating"] is None


def test_websocket_requires_team_access(client):
    token = login(client, "u2")["Authorization"][7:]
    with client.websocket_connect(f"/api/teams/team_lead/ws?token={token}") as ws:
        ws.send_text("ping")
        assert ws.receive_text() == "pong"  # heartbeat the client uses to detect dead sockets
        client.post("/api/teams/team_lead/issues", json={"title": "ping"}, headers={"Authorization": f"Bearer {token}"})
        assert ws.receive_json() == {"type": "changed", "topics": ["issues"]}
    with pytest.raises(Exception):
        with client.websocket_connect(f"/api/teams/team_ops/ws?token={token}") as ws:
            ws.receive_text()


# Database constraints reject invalid data even if the app is bypassed


@pytest.mark.parametrize(
    "sql",
    [
        "INSERT INTO scores VALUES ('m1','2026-11-10',1,NULL,NULL)",  # not a Monday
        "UPDATE issues SET priority=9 WHERE id='i1'",
        "UPDATE issues SET solved_at=now() WHERE id='i1'",  # solved without a note
        "UPDATE issues SET title='  ' WHERE id='i1'",
        "INSERT INTO issues (id,team_id,title,owner_id,created_at,source_measurable_id,source_week_start)"
        " VALUES ('dup','team_lead','dup','u2',now(),'m1','2026-11-02')",  # second unsolved Issue for i5's cell
        "UPDATE users SET role='superuser' WHERE id='u1'",
        "INSERT INTO meeting_ratings VALUES ('mt1','u9',5)",  # u9 did not attend
        "UPDATE meeting_ratings SET rating=0 WHERE meeting_id='mt1' AND user_id='u1'",
        "UPDATE meetings SET ended_at=NULL WHERE id IN ('mt1','mt2')",  # two active meetings in one team
    ],
)
def test_db_constraints(db, sql):
    with pytest.raises(IntegrityError):
        db.execute(text(sql))
        db.commit()
    db.rollback()
