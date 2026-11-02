# AI Office: make office | make office-build | make office-serve | make office-backend | make test | make replay
# Recipes use the "target: ; command" form so they do not depend on tab characters.

.PHONY: office office-build office-serve office-backend test test-go test-web replay

office: ; @bash scripts/dev.sh

office-build: ; cd web && (test -d node_modules || npm install) && npm run build

office-serve: office-build ; cd server && OFFICE_STATIC_DIR=$(CURDIR)/web/dist OFFICE_DB=$${OFFICE_DB:-$(CURDIR)/data/office.db} go run ./cmd/office

# The backend alone, no build: serves the last UI build (web/dist) when there is one, otherwise only the API.
office-backend: ; cd server && OFFICE_STATIC_DIR=$$(test -f $(CURDIR)/web/dist/index.html && echo $(CURDIR)/web/dist) OFFICE_DB=$${OFFICE_DB:-$(CURDIR)/data/office.db} go run ./cmd/office

test: test-go test-web

test-go: ; cd server && go vet ./... && go test ./...

test-web: ; cd web && (test -d node_modules || npm install) && npm test && npm run build

replay: ; @bash scripts/replay.sh
