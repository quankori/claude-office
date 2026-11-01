---
description: Sweep every repo in services/ with parallel Explore subagents and build .claude/context/service-map.md.
---

Build the service map at `.claude/context/service-map.md`.

## 1. List
Read `.claude/context/repos.md`. Units to scan: every sub-project, plus every repo that has no sub-projects. Nothing found → tell the user to copy their project folder (or the repos) into `services/` and start a new session, then stop. Sort by path and split into groups of ~5.

## 2. Parallel sweep
Call the **Explore** subagent (thoroughness "medium"), one per group, **all in the same message**. Prompt for each: the group's paths, read-only (no writing commands, no DB queries), and return **exactly this shape** per unit, with `path:line` wherever possible:

```
## <path>
- HEAD: <git -C <git repo> rev-parse --short HEAD>
- Purpose: <one sentence>
- Stack: go | next-app | next-pages | react-spa | other (<main framework>)
- Entrypoint: <path>
- Provides: HTTP <METHOD path → handler path:line> (≤ 15 most important); gRPC <Service/Method, proto path>
- Calls: <HTTP|gRPC> → <target service> (from base URL/config/client name) · path:line
- Produces events: <topic> · path:line
- Consumes events: <topic> (group) · path:line
- DB: engine; tables owned (migrations live in this repo); tables read/written but not owned; migration folder + tool
- Important config/env; feature flags
- Frontend (if FE): API base, BE endpoints called, query key factory, Zustand stores
- Unsure: <anything inferred>
```

## 3. Merge
Write `.claude/context/service-map.md` (overwrite):
1. Title and the line `Generated: <YYYY-MM-DD HH:MM> by /map-services · <N> units`.
2. **Overview table**: `Path | Stack | Purpose | APIs (count) | Produces | Consumes | Tables owned | HEAD`.
3. **Dependency graph**: a ```` ```mermaid ```` `graph LR` block with edges labeled `http`/`grpc`/`topic:<name>`, plus an edge table `From | To | Kind | Detail | Evidence`.
4. **DB table**: `Table | Owner | Other readers/writers | Notes` (flag shared tables as a risk).
5. **Topic table**: `Topic | Producers | Consumers`.
6. **Watch-outs**: dependency cycles, shared tables, topics without consumers/producers, units whose role is unclear.

## 4. Report
≤ 10 lines: units scanned, dependency edges, notable watch-outs, units that failed to scan (if any).
