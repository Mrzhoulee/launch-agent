# Find People For Me Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Sales button that has Claude search the web for up to 10 people who fit a launch and adds them to Sales with first messages written.

**Architecture:** Web search option on `askStructured`; a finder module that asks Claude and cleans the list; an adder that runs each person through `createProspect`; a server action and a button.

**Tech Stack:** Next.js 16, React 19, TypeScript, vitest, @anthropic-ai/sdk 1.x.

**Spec:** docs/superpowers/specs/2026-12-22-find-people-for-me-design.md

## Global Constraints

- At most 10 people a run; at most 8 web searches.
- Never invent people, links or emails; links must be http or https.
- Copy: plain words, no em dashes or en dashes.
- Otto asked for it live now: execute natively and push to main.

## Review Focus

- Claude returns a link already in Sales: skipped.
- Claude returns the same link twice, or a link that is not http or https: kept once, or dropped.
- One person fails in `createProspect`: the others are still added and the count says so.
- Web search is off for the organization: the error reaches the button.
- A paused turn: the call continues instead of failing.

---

### Task 1: Web search on askStructured

**Files:** Modify `src/lib/agent/claude.ts`; Test `src/lib/agent/web-search.test.ts`
**Interfaces:** Produces `askStructured({ ..., webSearch?: { maxUses: number } })`.

- [ ] Test: with a mocked SDK, `webSearch` sends a `web_search_20250305` tool with `max_uses`, and a `pause_turn` reply is continued with the assistant content until a parsed answer comes back.
- [ ] Run it, watch it fail; implement; run it, watch it pass; commit.

### Task 2: Finder and adder

**Files:** Create `src/lib/sales/auto-find.ts`; Test `src/lib/sales/auto-find.test.ts`
**Interfaces:** Produces `findPeople(workspace, launch, known: string[], ask?)`, `channelFor(person)`, `addFound(db, workspace, launchId, people, deps?)` returning `{ added, failed }`.

- [ ] Tests: cleaning (bad links dropped, duplicates and known links skipped, at most 10); channel choice; `addFound` adds people through `createProspect` and keeps going past a failure.
- [ ] Run, fail; implement; run, pass; commit.

### Task 3: Action, button, ship

**Files:** Modify `src/app/actions/sales.ts`, `src/components/sales.tsx`
- [ ] `findPeopleAction(launchId)` checks the launch is in the workspace, passes existing links as known, returns `{ added }` or `{ error }`.
- [ ] "Find people for me" button beside the searches button, with progress and result text.
- [ ] `npx tsc --noEmit`, `npx vitest run`, `npx next build` pass; push to main; run it on ignita.dev.
