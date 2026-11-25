# Sample failure artifact

These files come from a deliberately broken run of `frontend/e2e/meeting.spec.ts`: the expected meeting rating was changed from `8.0` to `7.0`, and the assertion failed with `Expected "7.0", Received "8.0"`. The change was reverted afterwards.

- `trace.zip`: the Playwright trace (actions, DOM snapshots, network and console). Open it with `npx playwright show-trace docs/failure-artifact/trace.zip`.
- `screenshot.png`: the facilitator's page at the moment of failure.

A real failure gives you the same files under `frontend/test-results/` (`trace: retain-on-failure`).
