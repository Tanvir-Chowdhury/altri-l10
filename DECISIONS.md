# Decision record

One page on the five decisions the brief leaves open (spec 2.8), with what each one costs.

## 1. Data model: how Issues and To-Dos link to their sources

Postgres tables mirror the domain: `teams`, `users` (one company-wide `role`), `memberships`, `measurables`, `scores`, `rocks`, `milestones`, `issues`, `todos`, `meetings`, `meeting_attendees` and `meeting_ratings`. Seed ids (`u1`, `m1`, `t12`) are the primary keys. New rows get prefixed random ids (`i_3f2a…`).

- **Weeks are a `date` holding the Monday in company time.** `scores` has the key `(measurable_id, week_start)`, and a `CHECK` makes sure `week_start` is a Monday. Instants are `timestamptz` (UTC). Dates without a time (`due_date`) are plain `date` values. All week and day math happens in one module (`app/rules.py`) using `America/Chicago`. It uses the **exclusive** end of a week (next Monday 00:00 local converted to UTC), so DST is handled correctly. DST ends on Nov 1 2026, and the seed puts `t11` and `t28/t29` right on that boundary.
- **Issue → Measurable week** uses two nullable columns, `source_measurable_id` and `source_week_start`. A CHECK makes sure both are set or neither is. I chose this over a polymorphic `source_type/source_id` because it keeps a real foreign key and lets a partial unique index enforce the no-duplicates rule (see 4). The cost is that each new source kind (Rock, To-Do: the bonus item) needs its own pair of columns.
- **To-Do → Issue** is a plain FK, `source_issue_id`.
- **Integrity lives in the database too.** There are CHECKs on the role enum, priority 1–5, rating 1–10, non-blank titles and the goal shape per type. "Solved" requires a non-blank note. Writing that rule exposed a classic bug: `length(NULL)` turns the CHECK into UNKNOWN, which Postgres accepts. A test now covers it. There is also a composite FK so that only attendees can rate, plus partial unique indexes for "one active meeting per team" and "one unsolved Issue per Measurable week".
- **Computed values are never stored.** Statuses, completion rates, Rock status and progress, Issue order and meeting rating are all computed from the rows by pure functions. The API, the rules report and the tests share one implementation.

## 2. API design

The API is REST with JSON, and the OpenAPI docs are at `/docs`. Every team resource lives under `/api/teams/{team_id}/…`, so one dependency (`team_access` / `team_writer`) enforces spec 2.4 for every route. Each resource is also re-checked against the team (`issue.team_id == team_id`), so a guessed id from another team returns 404. A forbidden team and an unknown team both return 403 with the same message, so ids can't be probed.

- Commands that aren't plain field updates are sub-resources: `POST …/issues/{id}/solve`, `POST …/measurables/{m}/scores/{week}/issue` (Make it an Issue), `POST …/meetings/{id}/advance|end|join`, and `PUT …/meetings/{id}/rating` (an idempotent upsert).
- Inputs are validated by Pydantic at the edge: trimmed non-blank titles, priority 1–5 or null, finite scores, rating 1–10, and a week that is a Monday inside the 13-week window. Rules that depend on state return 409, for example "only off-track cells", "Conclude only" and "already solved".
- Sign-in is a seeded-user switcher (the spec allows this). It issues an HMAC-signed bearer token that expires after 7 days. The frontend keeps it in `sessionStorage`, so two tabs can be two different people during a demo.

## 3. Real-time transport, and how meeting state is owned and recovered

- **The server owns meeting state, in the database.** The `meetings` row holds `section` and `section_started_at`. Advancing is a `SELECT … FOR UPDATE` plus an update, and only the facilitator may do it. The timer is never stored or ticked on the server. Clients compute `elapsed = server_now − section_started_at`, where each response carries `server_now` and the client corrects for its own clock offset. An overrun shows as "over time", and the section never advances on its own.
- **Transport: one WebSocket per team that only carries invalidation hints.** The message is `{"type":"changed","topics":["issues"]}` and never contains state. Clients react by refetching over REST (TanStack Query). Because the hint carries no state, recovery is simple: on every (re)connect the client refetches the whole team. A late join, a refresh or a reconnect (including the facilitator's) gets the current state with no special replay protocol. While the socket is down, queries fall back to 5-second polling.
- **Tradeoffs:** each change costs one extra round trip, but the payloads are tiny and it stays well under the one-second target. The hub runs in-process, so this runs as a **single API replica**. To scale out, publish through Postgres `LISTEN/NOTIFY` or Redis pub/sub. The message format stays the same.
- **Clock:** "now" is `APP_NOW` (default `2026-11-11T15:00:00Z`) and advances in real time from when the process starts, so meeting timers run while every date rule still sees the seed's day. `APP_CLOCK=frozen` pins it. The rules report and the tests always use a frozen clock.

## 4. Make it an Issue stays duplicate-free under concurrent requests

The partial unique index `uq_issue_unsolved_source ON issues(source_measurable_id, source_week_start) WHERE solved_at IS NULL` makes Postgres the arbiter. The endpoint runs `INSERT … ON CONFLICT DO NOTHING RETURNING id` and then reads the unsolved row for that cell. If two requests race, the second insert waits on the first transaction, then does nothing and reads the winner's row. The result is one Issue, one `201`, and `200` for everyone else, with no app-level locks and no retry loop. Once an Issue is solved, the index no longer covers it, so the cell can be raised again (spec: "returns the existing **unsolved** one"). The test fires 16 simultaneous requests from 16 clients, then asserts one `201`, one id and one row.

## 5. Keeping past meeting summaries unchanged after later edits (described, not built)

Summaries are computed today: statuses from the scores and the solved/created rows inside the meeting's time window. That is correct for the two seeded meetings, but it drifts if someone later edits a score for the reviewed week. The fix is to **freeze a snapshot when the meeting ends**:

- In the same transaction that sets `ended_at`, write `meetings.summary jsonb`. It holds the reviewed week, each Measurable's status *with the score and goal used to compute it* (so the snapshot explains itself), the solved Issue ids **and titles and notes**, the created To-Do ids and titles, the attendees and the final rating.
- `GET …/summary` returns the snapshot when it exists and falls back to computing (for the seeded meetings, or as a one-time backfill).
- Lock ratings and attendees once `ended_at` is set, with a trigger or a CHECK in the write path. Treat the snapshot as append-only. For a full history, store score and priority changes in an audit table (`entity, field, old, new, by, at`), so any summary can be re-derived "as of" its end time.

The cost is some duplicated data, and the snapshot schema needs a version tag if its shape changes. That is cheap compared with a summary that silently changes after the meeting.
