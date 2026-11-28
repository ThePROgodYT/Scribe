.PHONY: test dev typecheck

test:
	cd web && npx vitest run

typecheck:
	cd web && npx tsc --noEmit

dev:
	cd web && npm run dev
