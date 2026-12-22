# Find emails Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Find an email for every Sales To send person and put a Claude written email for each in the Queue, sent through Sales on approval.
**Architecture:** New `src/lib/sales/emails.ts` finds and queues; `actions.prospect_id` links a Queue item to a Sales person; `executeAction` sends linked items through Sales; the cron tick finishes leftover searches.
**Tech Stack:** Next.js 16 server actions, Drizzle + libsql, vitest, Claude web search via `askStructured`.
**Spec:** docs/superpowers/specs/2026-12-22-find-emails-design.md

## Global Constraints
- Copy: plain words, no em or en dashes.
- Never send without approval: Queue items are always `pending`.
- Never invent emails; skip platform, noreply and example addresses.
- One press starts new people only until 160 s; the tick only until 170 s after it began.

## Review Focus
- Two runs claim the same person: only one may search (atomic claim).
- Claude returns an email that is not on the readable page it cites: dropped.
- Person deleted or sent from Sales while its Queue item waits: no second send.
- Draft edited in Sales after queueing: Queue shows and sends the new words.
- A failure mid person: back to queued, email kept, no duplicate task.

### Task 1: Data
**Files:** schema.ts, types.ts, time.ts, drizzle/0016_*.sql, time.test.ts
**Produces:** `EmailSearch = "queued" | "working" | "found" | "none"`; `prospects.emailSearch`, `prospects.emailSearchAt`; `actions.prospectId` (FK prospects, cascade); `localTime(instant, tz): string` (HH:mm).
- [ ] Test `localTime` gives "17:09" for 2026-12-22T10:09Z in Asia/Bangkok; run, FAIL.
- [ ] Add columns, type, `localTime`; `npm run db:generate`; run tests, PASS; commit.

### Task 2: Emails on a page
**Files:** sales/emails.ts, page-reader.ts, sales/emails.test.ts
**Produces:** `emailsOnPage(html): string[]` (lowercase, unique: mailto, text, cfemail, [at]/[dot]); `pickEmail(emails, link): string | null` (drops junk and platform domains, prefers the link's own domain); `fetchHtml(link): Promise<{ url; html }>` with readPage's guards (readPage now uses it).
- [ ] Tests: mailto + text found; Cloudflare `data-cfemail` decoded; `sales [at] shop [dot] com` read; `logo@2x.png`, `noreply@`, `@example.com`, `@ebay.com` dropped; own domain preferred over gmail; FAIL, implement, PASS, commit.

### Task 3: findEmail
**Files:** sales/emails.ts, sales/emails.test.ts
**Produces:** `findEmail(workspace, person: { name; link; notes }, deps: { fetchHtml?; ask? }): Promise<{ email; source } | null>`
- Page first (skipped for walled hosts); then `ask` with `webSearch: { maxUses: 5 }`, schema `{ email, source }`; verify by opening source: on page → keep; page fails or under 1000 chars of text → keep; else drop.
- [ ] Tests: page email used without Claude; Claude email kept when source shows it; dropped when readable source lacks it; kept when source cannot load; platform email from Claude dropped; empty answer gives null. FAIL, implement, PASS, commit.

### Task 4: Queue item that sends through Sales
**Files:** sales/index.ts, integrations/execute.ts, sales/queue-email.test.ts
**Produces:** `queueEmailTask(db, workspace, p, source, now): Promise<boolean>` (task "Email <name>", channel gmail, status drafted; action pending with prospectId; skips when one is open); `sendQueuedEmail(db, workspace, action, now): Promise<ActionResult>`; `syncQueuedEmail(db, prospectId)`; executeAction routes `action.prospectId` via dynamic import of `../sales`.
- [ ] Tests: task + pending action created once; approved words saved to the person and sent, person moves to sent; deleted person removes the item; Sales draft edit updates the waiting item; Sales send closes it; executeAction calls sendQueuedEmail. FAIL, implement, PASS, commit.

### Task 5: Search runner
**Files:** sales/emails.ts, app/api/cron/tick/route.ts, sales/emails.test.ts
**Produces:** `queueEmailSearch(db, workspaceId): Promise<number>`; `runEmailSearch(db, workspace, { deadline, deps }): Promise<{ found; none; failed; left }>` (claim, 5 at a time); `runQueuedEmailSearches(db, deadline)` for the tick.
- Per person: search if no email (save email + note), rewrite as email when needed, `queueEmailTask`, mark found; nothing found marks none; error puts it back to queued.
- [ ] Tests: queue marks only unsearched To send people; found person gets email, subject and a Queue item; none marked; failure back to queued keeping the email; a claimed person is not searched twice; deadline stops new work. FAIL, implement, PASS, commit.

### Task 6: Buttons and status
**Files:** app/actions/sales.ts, app/app/sales/page.tsx, components/sales.tsx, app/actions/find-emails.test.ts
**Produces:** `findEmailsAction(): Promise<Result>`; findPeopleAction queues; Find people chains Find emails; To send bar and card lines.
- [ ] Test the action message for found, none and left; FAIL, implement, PASS, commit.

### Task 7: Ship
- [ ] `npx tsc --noEmit`, `npx vitest run`, `npx next build` all clean; fast forward main; push; run on CONNEX live.
