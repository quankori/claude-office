# Shortcuts from the workspace root. AI Office details: tools/office/Makefile.

.PHONY: office office-replay office-test hooks-test

office: ; @$(MAKE) --no-print-directory -C tools/office office

office-replay: ; @$(MAKE) --no-print-directory -C tools/office replay

office-test: ; @$(MAKE) --no-print-directory -C tools/office test

hooks-test: ; @bash .claude/hooks/tests/run-guard-tests.sh
