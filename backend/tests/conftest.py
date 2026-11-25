"""Fixtures: a real Postgres test database, migrated once, re-seeded per test, frozen clock.

Clock strategy: the app clock is frozen at the seed's "now"
(2026-11-11T15:00:00Z) for every test; tests that need another date call
clock.set(...). Fixture strategy: each test starts from a freshly seeded
database (TRUNCATE + seed.json), so tests never depend on each other.
"""

from __future__ import annotations

import os

os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+psycopg://altri:altri@localhost:5432/altri_test"
)

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.config import DEFAULT_NOW, clock, parse_now
from app.db import SessionLocal, engine
from app.main import app
from app.seed import seed

BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


@pytest.fixture(scope="session", autouse=True)
def migrated():
    with engine.begin() as conn:
        conn.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public"))
    cfg = Config(os.path.join(BACKEND, "alembic.ini"))
    cfg.set_main_option("script_location", os.path.join(BACKEND, "alembic"))
    command.upgrade(cfg, "head")


@pytest.fixture(autouse=True)
def fresh_db():
    clock.set(parse_now(DEFAULT_NOW), frozen=True)
    with SessionLocal() as db:
        seed(db, reset=True)
    yield


@pytest.fixture
def db():
    with SessionLocal() as session:
        yield session


def login(client: TestClient, user_id: str) -> dict:
    token = client.post("/api/auth/login", json={"user_id": user_id}).json()["token"]
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


@pytest.fixture
def as_user(client):
    """as_user('u2') -> auth headers for that seeded user."""
    return lambda uid: login(client, uid)
