.PHONY: setup lint test dev up down smoke

setup:
	cd server && bun install --frozen-lockfile && bun run generate

lint:
	cd server && bun run lint && bun run typecheck

# The tests use a database and a virtual host of RabbitMQ of their own
test:
	docker compose up --detach --wait db rabbitmq mailpit
	cd server && bun run test

# To work on the code. A service starts again when one of its files changes.
dev:
	docker compose up --detach --wait db rabbitmq mailpit
	cd server && bun run migrate && bun run dev

up:
	docker compose up --build --detach --wait

down:
	docker compose down

# Needs the running services: make up, or make dev
smoke:
	cd server && bun run smoke
