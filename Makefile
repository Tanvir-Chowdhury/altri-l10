.PHONY: up down test report reset

APP_NOW ?= 2026-11-11T15:00:00Z

up:      ## Start the whole stack with seed data
	docker compose up -d --build --wait

down:
	docker compose down

test:    ## Rule, API and E2E tests
	./scripts/test.sh

report:  ## Print the rules report JSON for APP_NOW, computed on a freshly seeded schema
	@docker compose exec -T -e APP_NOW=$(APP_NOW) api python -m app.report

reset:   ## Wipe app data back to seed.json
	docker compose exec -T api python -m app.seed --reset
