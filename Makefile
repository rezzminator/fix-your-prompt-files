# Every check, run in one go. CI's runner has Node 22 already; locally mise gives it where installed.
RUN := $(if $(CI),,$(if $(shell command -v mise),mise exec node@22 --))

.PHONY: check

check: export CLAUDE_CODE_ENABLE_FUNCTION_HOOKS := 1
check:
	$(RUN) npm ci
	$(RUN) npm test
	$(RUN) npm run typecheck
	$(RUN) npm run validate:plugin
	$(RUN) npm run check:structure
