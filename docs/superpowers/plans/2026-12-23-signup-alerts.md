# Signup alerts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Post to Otto's #signups Slack channel when someone signs up, starts their first launch or pays.
**Architecture:** `src/lib/owner-alerts.ts` writes and sends each message. A new `owner_alerts` table holds one row per event, so each is sent once. Signup sends after the response; launches and payments send in line.
**Tech Stack:** Next.js 16 (`after`), Drizzle + libsql, vitest.
**Spec:** docs/superpowers/specs/2026-12-23-signup-alerts-design.md

## Global Constraints
- Copy: plain words, no em or en dashes.
- Setting: `SIGNUPS_SLACK_WEBHOOK_URL`. Only an https link on hooks.slack.com is used. Empty means off.
- An alert never throws and gives up after 4 seconds.

## Review Focus
- Stripe sends three events for one purchase, some at the same time: one message.
- People who already launched or paid before this ships: no "first launch" or "started a plan" at their next launch, replan or renewal.
- A name like `<!channel>` or one with a line break: shown as plain text on one line.
- Slack answers with an error or hangs: signup, launch and payment still finish.
- The link is missing or is not a Slack link: nothing is sent anywhere.

### Task 1: The messages
**Files:** Create `src/lib/owner-alerts.ts`, `src/lib/owner-alerts.test.ts`, `drizzle/0019_*.sql`. Modify `src/lib/db/schema.ts`.
**Produces:** table `ownerAlerts { id text pk, sentAt }`; `alertSignup(db, { user, workspace, google?, team? }): Promise<void>`; `alertFirstLaunch(db, workspace, launch, userId?): Promise<void>`; `alertPaid(db, workspace, sub, plan): Promise<void>`.
- [ ] Tests: signup text with company and email; Google text without a made up company; team text; `<!channel>` and line breaks made plain; off without a link and for a link that is not Slack; Slack 500 and a hang do not throw and leave no row; first launch once and not for a workspace with an older launch; paid once per subscription. Run, FAIL.
- [ ] Add the table, `npm run db:generate`, write the module. Run, PASS. Commit.

### Task 2: The moments
**Files:** Modify `src/app/actions/accounts.ts`, `src/app/api/connect/google/callback/route.ts`, `src/lib/agent/launches.ts`, `src/lib/billing/stripe.ts`. Test: `src/app/actions/signup-alerts.test.ts`, `src/lib/billing/stripe.test.ts`.
**Consumes:** Task 1's three functions.
- [ ] Tests: `signUpAction` sends one signup alert, and one team alert with an invite; the Google callback alerts a new account and stays quiet for a returning one; `createLaunch` alerts the first launch only; three Stripe events for one purchase send one message; a renewal, a plan switch and a cancel send none; coming back with a new subscription sends one. Run, FAIL.
- [ ] Wire the calls. Run, PASS. Commit.

### Task 3: Settings and privacy
**Files:** Modify `.env.example`, `README.md`, `src/app/privacy/page.tsx`.
- [ ] Add the setting with how to get the link, a README line, and Slack to "Who else handles it". `npx tsc --noEmit`, `npx vitest run`, `npx next build` clean. Commit.
