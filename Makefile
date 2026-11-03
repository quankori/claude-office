# Shortcuts from the workspace root. AI Office details: tools/office/Makefile.

.PHONY: import office office-serve office-backend office-replay office-test hooks-test

# Link folders with your code into services/ instead of copying them (asks for the path; or SRC=<path> [NAME=<name>]).
# Only values typed on the command line count: WSL and some shells export NAME (the host name).
IMPORT_SRC = $(if $(filter command line,$(origin SRC)),$(SRC))
IMPORT_NAME = $(if $(filter command line,$(origin NAME)),$(NAME))
import: ; @bash scripts/import-services.sh $(if $(IMPORT_NAME),--name "$(IMPORT_NAME)") $(if $(IMPORT_SRC),"$(IMPORT_SRC)")

office: ; @$(MAKE) --no-print-directory -C tools/office office

office-serve: ; @$(MAKE) --no-print-directory -C tools/office office-serve

office-backend: ; @$(MAKE) --no-print-directory -C tools/office office-backend

office-replay: ; @$(MAKE) --no-print-directory -C tools/office replay

office-test: ; @$(MAKE) --no-print-directory -C tools/office test

hooks-test: ; @bash .claude/hooks/tests/run-guard-tests.sh
