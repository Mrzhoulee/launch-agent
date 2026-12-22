# Step by step setup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace New launch with a five screen setup (link, situation, date, Claude's read, tools) that ends in a launch with its plan.

**Architecture:** A client component holds the steps. One server action reads the page and returns the setup plus the product brief from one Claude call; another creates the launch with that brief so `createLaunch` does not read the page again. Relaunch is a new launch type.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, zod, Drizzle, vitest.

**Spec:** `docs/superpowers/specs/2026-12-22-step-by-step-setup-design.md`

## Global Constraints

- One Claude call for the read in step 4; creating the launch must not read the page again.
- Claude may only use facts from the page and the user's words.
- No em dashes in copy.
- Without Claude (`hasClaude()` false) New launch shows the full form, as today.
- Setup does not ask for voice or contacts (builder's call: both stay on the full form; they default to empty).

## Review Focus

- A user who picks only "tell Claude" text: Claude picks the type, the date step is optional.
- A page that cannot be read with no words: plain error, Back works, no launch created.
- Plan limit reached (`assertLaunchRoom`): the error shows on step 5 and nothing is created.
- Coming back from the Tools tab: statuses refresh, ticks the user made are kept.
- A goal with no number ("more signups"): goal tracker number stays empty, launch still created.

---

### Task 1: Relaunch type and one goal field

**Files:** Modify `src/lib/types.ts`, `src/lib/launch-types.ts`, `src/lib/agent/templates.ts`, `src/lib/agent/prep.ts`, `src/app/actions/launches.ts`, `src/components/launch-form.tsx`. Create `src/lib/goal.ts`, test `src/lib/goal.test.ts`.

**Interfaces:** Produces `"relaunch"` in `LAUNCH_TYPES`; `goalNumber(goal: string): number | null` in `src/lib/goal.ts`.

- [ ] Tests `goal.test.ts`: `goalNumber("300 signups") === 300`, `goalNumber("1,000 downloads in week one") === 1000`, `goalNumber("5k visitors") === 5000`, `goalNumber("more signups") === null`.
- [ ] Run `npx vitest run src/lib/goal.test.ts`: fails.
- [ ] Implement `goalNumber`: first number, commas allowed, a k right after multiplies by 1000, rounded.
- [ ] Add `relaunch` to `LAUNCH_TYPES` and entries to `LAUNCH_TYPE_INFO` (label "Relaunch", description "Already live and launching again, like coming back to Product Hunt with a new version."), `LAUNCH_TYPE_GUIDANCE`, `CHECKLISTS`, `OUTREACH`, `ASSETS`.
- [ ] Full form: remove the Goal number field; `createLaunchAction` uses `goalTarget` when sent, otherwise `goalNumber(goal)`.
- [ ] Run `npx tsc --noEmit && npx vitest run`: all pass. Commit.

### Task 2: One call reads the page for setup

**Files:** Modify `src/lib/agent/quickstart.ts`; test `src/lib/agent/quickstart.test.ts`.

**Interfaces:** Produces `readSetup(workspaceId: string, input: SetupInput, today: string, deps?: Deps): Promise<{ setup: QuickStart; brief: ProductBrief | null }>` with `SetupInput = { link: string; notes: string; situation: string; type: LaunchType | null; date: string | null }`.

- [ ] Tests: `returns the setup and the page brief from one Claude call` (fake read and ask; ask called once; brief has the fake gaps and url); `keeps the picked type and date` (type relaunch, date 2027-01-15 override Claude's); `fills from the user's words when the page cannot be read` (brief null, ask called once, prompt has the words and the situation); `explains when the page cannot be read and there are no words` (QuickStartError).
- [ ] Run: fails.
- [ ] Implement with the page reading shared with `quickStart` (same link and error rules). Schema adds the brief fields with the descriptions from `product.ts`. `thin` when page text under 300 characters.
- [ ] Run: passes. Commit.

### Task 3: Create the launch with the brief already read

**Files:** Modify `src/lib/agent/launches.ts`; test `src/lib/agent/setup-create.test.ts`.

**Interfaces:** `createLaunch(db, workspace, input, opts: { …, brief?: ProductBrief | null })`.

- [ ] Test (demo mode, no Claude key, `./product` mocked): with `brief` given, `analyzeProduct` is not called and the saved launch has that `productBrief`.
- [ ] Implement: when `opts.brief` is set, save it and skip `analyzeProduct`.
- [ ] Run: passes. Commit.

### Task 4: Setup screens and actions

**Files:** Create `src/lib/tool-options.ts`, `src/app/actions/setup.ts`, `src/components/launch-setup.tsx`. Modify `src/app/app/launches/new/page.tsx`, `src/app/app/page.tsx`.

**Interfaces:** `loadToolOptions(db, workspace): Promise<ToolOption[]>` (moved from the page); actions `readSetupAction(input)`, `toolOptionsAction()`, `createFromSetupAction(input): Promise<{ error?: string }>` (redirects to the launch on success).

- [ ] Move the tool list code from the page into `loadToolOptions`; the page and `toolOptionsAction` use it.
- [ ] `createFromSetupAction`: same checks as the full form (name, type, product, audience, goal, date not past, https link, at least one tool, `assertLaunchRoom`), brief checked with zod and capped, `goalTarget` from `goalNumber`, `createLaunch` with `brief`, then redirect.
- [ ] `LaunchSetup` screens per the spec, Back on every step after the first, "Step N of 5", statuses refresh on window focus.
- [ ] Page: setup by default, full form with `?manual=1` or without Claude. `/app` sends a workspace with no launches to New launch.
- [ ] Run `npx tsc --noEmit && npx vitest run && npx next build`. Commit.

### Task 5: Ship

- [ ] Push to main, wait for the deploy, walk through the setup on ignita.dev as a relaunch up to step 5 without creating a launch.
