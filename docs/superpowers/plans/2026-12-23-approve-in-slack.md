# Approve in Slack Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Show each new draft in the customer's Slack with Approve and Deny buttons that work like the website.
**Architecture:** `src/lib/slack/` holds four small parts: message (what is shown), request (is it really Slack), people (who is who), click (what a tap does). Approving moves out of the server action into `src/lib/agent/decide.ts`, so the website and Slack share it. Alerts send the messages. One route receives taps.
**Tech Stack:** Next.js 16 (`after`), Drizzle + libsql, vitest. No new packages.
**Spec:** docs/superpowers/specs/2026-12-23-approve-in-slack-design.md

## Global Constraints
- Copy: plain words, no em or en dashes. The buttons say Approve, Deny and Open in Ignita.
- Setting: `SLACK_SIGNING_SECRET`. Without it no buttons are sent and every tap is refused.
- Slack limits: 3000 characters per text block, a tap answered within 3 seconds, a reply link good for 30 minutes and only on hooks.slack.com.
- A tap's signature is `v0=` + HMAC SHA256 of `v0:<timestamp>:<raw body>`, and older than 5 minutes is refused.
- Typed text is shown in `plain_text` blocks or escaped, never as Slack formatting.

## Review Focus
- The draft was edited, moved or got a new image after it was posted: the old button must not approve the new version.
- Someone in another Slack workspace makes a button with a stolen draft id: refused, and told nothing about the draft.
- Someone sends their own link page to a teammate to act as them: the page names the Slack person and asks first.
- Two people tap at the same moment, or one taps while the website approves: decided once, sent once.
- Two scheduled runs overlap, or Slack fails halfway: no draft posted twice, the rest counted in the last line.

### Task 1: One way to approve and deny
**Files:** Create `src/lib/agent/decide.ts`, `src/lib/agent/decide.test.ts`. Modify `src/app/actions/queue.ts`.
**Produces:** `approveDraft(db, workspace, userId, action, payload?): Promise<{ error: string } | { action: Action; note?: string }>`; `denyDraft(db, action, userId): Promise<Action | null>` (null when someone else decided first); `draftProblems(workspace, action, payload?): string[]`.
- [ ] Tests: approve for later, approve when due sends, quiet hours note, a blank blocks it, a second approve says it was handled, deny. FAIL, implement, move `approveAction` and `skipAction` onto it, PASS, commit.

### Task 2: The message
**Files:** Create `src/lib/slack/message.ts`, `src/lib/slack/message.test.ts`.
**Produces:** `type SlackMessage = { text: string; blocks: unknown[] }`; `type Draft = { action: Action; launchName: string; taskTitle: string }`; `draftVersion(action): string`; `draftMessage(workspace, draft, opts?: { note?: string }): SlackMessage`; `decidedMessage(workspace, draft, line: string): SlackMessage`; `plain(text): string` (moved here from owner alerts).
- [ ] Tests: post, email with and without a recipient, event, clip, listing; escaping; over 9000 characters has no Approve; a blank has no Approve and says why; version changes with text, time and image; decided message has no buttons. FAIL, implement, PASS, commit.

### Task 3: Who pressed
**Files:** Create `src/lib/slack/request.ts`, `src/lib/slack/people.ts`, tests, `drizzle/0020_*.sql`. Modify `src/lib/db/schema.ts`.
**Produces:** `fromSlack(headers, raw, now?): boolean`; `readClick(raw): Click | null` with `{ kind: "approve" | "deny"; draftId; version; teamId; slackId; slackName; responseUrl }`; `linkPerson(db, { workspaceId, slackId, userId })`; `personFor(db, workspaceId, slackId): Promise<User | null>` (team members only); `linkToken({ workspaceId, slackId, slackName })`, `readLinkToken(token)` (1 hour).
- [ ] Tests: good, wrong, old and missing signature; no secret refuses; a removed teammate is nobody; expired and altered tokens. FAIL, implement, PASS, commit.

### Task 4: The tap
**Files:** Create `src/lib/slack/click.ts`, `src/lib/slack/click.test.ts`, `src/app/api/slack/interactions/route.ts`.
**Produces:** `handleClick(db, click, now?): Promise<{ replace?: SlackMessage; whisper?: SlackMessage }>`; `POST` answers 401 or 200 at once and works after the response.
- [ ] Tests: every line of Behaviour about taps and every Review Focus line about them. FAIL, implement, PASS, commit.

### Task 5: Sending drafts
**Files:** Modify `src/lib/agent/alerts.ts`. Test `src/lib/agent/alerts.test.ts`.
- [ ] Tests: one message per new draft; 10 then the rest line; a pasted link and a missing secret get the old line; a half failed run; overlapping runs; quiet hours. FAIL, implement, PASS, commit.

### Task 6: Connecting
**Files:** Modify `src/lib/integrations/oauth.ts`, `src/app/api/connect/oauth/[tool]/callback/route.ts`, `catalog.ts`, `src/app/app/tools/page.tsx`. Create `src/app/slack/link/page.tsx`, `src/components/slack-link-button.tsx`, `src/app/actions/slack.ts`.
- [ ] Tests: sign in keeps the Slack workspace and links the person; alerts turn on unless another tool is picked; `linkSlackAction` links a teammate and refuses others. FAIL, implement, PASS, commit.

### Task 7: Ship check
- [ ] `.env.example`, privacy page. Types, all tests, build. A real run with a stand in for Slack, and the messages checked in Slack's own Block Kit Builder. Commit.
