# Altri L10

A team workspace for the weekly Level 10 Meeting. Each team gets a **Scorecard** (13 weeks of Measurables), **Issues**, **To-Dos** and **Rocks**, plus a live meeting page that stays in sync across browsers.

**Stack:** Next.js 15 (TypeScript, Tailwind v4, shadcn/ui, TanStack Query) · FastAPI · SQLAlchemy 2 · Alembic · Postgres 16. Design decisions and their tradeoffs are in [DECISIONS.md](DECISIONS.md).

## Run it

```bash
docker compose up --build
```

- App: http://localhost:3000. Pick a seeded user. To see the meeting sync, open a second browser (or a second tab, since sign-in is per tab) as someone else.
- API and interactive docs: http://localhost:8000/docs
- The API container runs migrations, then seeds. Seeding is idempotent (`INSERT … ON CONFLICT DO NOTHING`), so restarts are safe. `make reset` wipes app data back to `seed.json`.
- `APP_NOW` sets "now" (default `2026-11-11T15:00:00Z`), e.g. `APP_NOW=2026-12-01T15:00:00Z docker compose up`.

## Rules report

```bash
make report                                  # = docker compose exec -T api python -m app.report
make report APP_NOW=2026-12-01T15:00:00Z     # any other date
```

The command builds a temporary Postgres schema, seeds it, prints the JSON and drops the schema, so the report is always computed on a **freshly seeded database** and never touches app data (`--current-db` reports on live data instead). The output for the default `APP_NOW` is committed as [`rules_report.json`](rules_report.json), and a test fails if the code and the file disagree.

## Tests

```bash
make test        # = ./scripts/test.sh : starts the stack, runs pytest in the api container, then Playwright
```

Needs Docker with Compose, and Node 22 LTS for Playwright. On Node 26, Playwright's browser download hung while unzipping on my machine.

| Layer | Where | What |
|---|---|---|
| Rule tests | `backend/tests/test_rules.py` | Every rule in spec 2.6 with boundary cases: goal boundaries, closed vs current week with no score, exactly 90%, done one minute after the week ends (in Chicago time, across the DST change), due today vs overdue, Milestone due today, 12.5% → 13, 8.25 → 8.3, Issue order. Also checks the report against `rules_report.json`. |
| API tests | `backend/tests/test_api.py` | Another team's data is refused on every route. Every Observer write is refused. A forged token is refused. Make it an Issue sent by **16 concurrent clients** gives one Issue. Validation. The full meeting lifecycle and its role rules. Raw SQL against the DB constraints. |
| E2E | `frontend/e2e/meeting.spec.ts` | Two separate Chromium browsers. The facilitator starts and advances, and the teammate follows within 2 s. Live join, live rating, a refresh recovers state, and the end shows the summary. |

**Fixture and clock strategy.** pytest runs against a real Postgres (`altri_test`), migrated once per session. Before each test the database is `TRUNCATE`d and re-seeded from `seed.json`, and the app clock is **frozen** at `APP_NOW` (`clock.set(...)` moves it when a test needs to). Tests are independent and deterministic. Playwright's `globalSetup` re-seeds the running stack (`E2E_RESET_CMD`), and the live clock starts from `APP_NOW`, so timers tick. **Failure artifact:** on failure, Playwright keeps a trace for each browser (`trace: retain-on-failure`; it also covers the second browser). A sample trace from a deliberately broken run is in [`docs/failure-artifact/`](docs/failure-artifact/). Open it with `npx playwright show-trace <zip>`.

Running without Docker: start Postgres and set `DATABASE_URL` / `TEST_DATABASE_URL`. Then in `backend/`: `pip install -r requirements-dev.txt && alembic upgrade head && python -m app.seed && pytest`. In `frontend/`: `npm ci && npm run dev`, then `E2E_RESET_CMD="cd backend && python -m app.seed --reset" npx playwright test`.

## Assumptions (calls I made where the brief was open)

- **Sign-in** is a seeded-user switcher with a signed bearer token, as the brief allows. The token is kept per tab.
- **Team access:** Admins reach every team. Others reach only their memberships. A forbidden team and an unknown team give the same 403, so ids can't be probed.
- **To-Do owners** must be Admins or Team Members who are **members of that team**. Observers and non-members are rejected.
- **Make it an Issue** is only allowed on an off-track cell. If the cell already has an unsolved Issue, that Issue is returned whatever the cell's status. After the Issue is solved, a new one can be raised.
- **Score edits** are limited to the 13 visible weeks. Saving an empty value clears the score. Scores can't be entered for future weeks.
- **Re-marking a done To-Do as done** keeps its original done time. Undo clears it.
- **"Issues solved / To-Dos created during the meeting"** means the meeting's team, within `[started_at, ended_at]`. This matches the seeded meetings (mt1 → i7/t20, mt2 → i6/t30).
- **The meeting reviews the last closed week relative to its start** (spec: "the last closed week"). Ratings open in Conclude. Observers join but don't rate.
- **The app clock** starts at `APP_NOW` and ticks in real time, so timers work. A restart resets it to `APP_NOW`.

## Known limitations

- The real-time hub runs in-process, so the API must run as a **single replica**. Postgres `LISTEN/NOTIFY` or Redis would remove that limit; see DECISIONS §3.
- Meeting summaries are computed, not frozen. DECISIONS §5 describes the snapshot design.
- Concurrent edits to a score or a priority follow "last save wins", with no lost-update protection (that is a bonus item, not built). The bonus Make it an Issue from Rocks and To-Dos is also not built.
- If the server restarts during a meeting, the clock resets to `APP_NOW`, which can make section timers jump.
- There is no audit trail and no rate limiting. The token secret defaults to a dev value, so set `SECRET_KEY` in any real deployment.

## AI tools used

I built this with **Claude Code (Claude Opus)** as a pair programmer, working from the brief, `seed.json` and the README.

- **Backend:** Claude drafted the schema, routes and rules. I hand-checked each spec 2.6 rule against the seed to confirm the deliberate edge cases (exactly 90%, the minute either side of a week boundary, the DST change, 12.5%, 8.25). A failing test caught a CHECK constraint that let NULL through, and I fixed it.
- **Frontend:** Claude generated the components. A first pass came out looking generic (indigo gradients, glass, rounded cards), so I redesigned it against the `frontend-ui-engineering` "avoid the AI aesthetic" checklist: monochrome graphite chrome, Geist and Geist Mono, hairline borders, and color only for data state. I reviewed it in the browser.
- **Tests and docs:** Claude drafted the tests and this README. I can walk through any part of the code.
