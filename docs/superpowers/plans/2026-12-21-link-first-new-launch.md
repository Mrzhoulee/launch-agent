# Link first New launch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** New launch starts with just a product link; Claude reads the site and fills in the whole form for the user to check.

**Architecture:** `quickStart` takes a link and an optional note, reads the page with the existing `readPage`, and asks Claude to fill the setup from the page and note only. The New launch form shows a link first box and keeps the full form hidden until it is filled or the user chooses to fill it in themselves.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, zod, vitest.

**Spec:** `docs/superpowers/specs/2026-12-21-link-first-new-launch-design.md`

## Global Constraints

- One Claude action per fill (one `askStructured` call), as today.
- Claude may only use facts from the product page and the person's note.
- No em dashes in any copy.
- When Claude is not available (`canClaude` false), the full form shows straight away.

## Review Focus

- A link typed without https:// (fylla.io): read https://fylla.io and use that as the product link.
- A page that cannot be read (timeout, 404, not HTML) with no note: a plain error that asks for a sentence or two in the note, no Claude call.
- A page that cannot be read but a note is given: fill from the note alone.
- Neither link nor note: ask for one, no Claude call, no page read.
- A create that fails server validation after a fill: the full form must stay visible with the user's values.

---

### Task 1: quickStart reads the product page

**Files:**
- Modify: `src/lib/agent/quickstart.ts`
- Test: `src/lib/agent/quickstart.test.ts` (new)

**Interfaces:**
- Produces: `export type QuickStartInput = { link: string; notes: string }`, `export class QuickStartError extends Error {}`, `export async function quickStart(workspaceId: string, input: QuickStartInput, today: string, deps?: { read?: (link: string) => Promise<Page>; ask?: typeof askStructured }): Promise<QuickStart>`. `QuickStart` is unchanged.

- [ ] **Step 1: Write the failing tests** in `quickstart.test.ts` with a fake `read` (records links, returns `{ url, title: "Fylla", description: "Forms that fill themselves", text: "Fylla turns any PDF into a smart form." }`) and a fake `ask` (records the prompt, returns a valid setup with `link: ""`):
  - `reads the product page and gives Claude its text`: input `{ link: "https://fylla.io", notes: "" }`; reads equal `["https://fylla.io"]`; prompt contains `Fylla turns any PDF into a smart form.`; result `link` is `https://fylla.io`.
  - `adds https:// to a bare link`: input link `fylla.io`; reads equal `["https://fylla.io"]`.
  - `explains when the page cannot be read and there is no note`: read throws `new PageError("The page did not load in time. Check that it is live.")`; rejects with `QuickStartError` whose message contains `couldn't read` and `a sentence or two`; ask not called.
  - `fills from the note when the page cannot be read`: same failing read, notes `Launching our iOS app for indie musicians on the 20th`; ask called once; prompt contains the note.
  - `asks for a link or a note when both are empty`: input `{ link: " ", notes: "" }`; rejects with `QuickStartError`; neither read nor ask called.
- [ ] **Step 2:** Run `npx vitest run src/lib/agent/quickstart.test.ts`. Expected: FAIL (old signature).
- [ ] **Step 3: Implement** the new `quickStart`. Normalize the link (trim, add `https://` when it has no scheme). Read it with `deps.read ?? readPage`; on error keep the error's message as the reason. With no page and a note under 10 characters, throw `QuickStartError(\`Claude couldn't read that page. ${reason} Add a sentence or two about your product in the note and try again.\`)`. With neither link nor note, throw `QuickStartError("Paste your product link, or describe your product in a sentence or two.")`. Prompt: today, the tools list, then `Product page (url)` with title, description and text when read, then `Notes from the person` when given. System prompt says to use only facts from the product page and the notes. Result `link`: the normalized input link when given, otherwise the model's link if it starts with http. Keep the existing date and channel clean up.
- [ ] **Step 4:** Run the same command. Expected: 5 passed.
- [ ] **Step 5: Commit** `quickstart.ts` and `quickstart.test.ts`: "Quick start reads the product page".

### Task 2: Link first box on New launch

**Files:**
- Modify: `src/app/actions/launches.ts` (`quickStartAction`)
- Modify: `src/components/launch-form.tsx`

**Interfaces:**
- Consumes: `quickStart(workspaceId, { link, notes }, today)` and `QuickStartError` from Task 1.
- Produces: `quickStartAction(input: { link: string; notes: string }): Promise<{ error?: string; setup?: QuickStart }>`.

- [ ] **Step 1: Change `quickStartAction`** to take `{ link, notes }` and pass it on; drop its own 10 character check (quickStart now owns the checks).
- [ ] **Step 2: Change the box in `launch-form.tsx`.** Label `Paste your product link and Claude fills in the rest`; a URL input (placeholder `https://yourproduct.com`); an optional note labelled `Anything your site doesn't say? Launch date, goal` (placeholder `Launching on Product Hunt on the 20th. Goal is 300 signups.`); button `Fill it in`, busy text `Claude is reading your site`, disabled while busy or when both fields are empty; a text button `Or fill it in yourself` that shows the form.
- [ ] **Step 3: Hide the form until it is needed.** Show the `<form>` when Claude is unavailable, after a fill, after `Or fill it in yourself`, or when `state.error` or `state.values` is set. After a fill, show above the form: `Claude filled this in from your site. Check each field, then create your launch.`
- [ ] **Step 4: Change the product hint** to `Check this in your own words. Every post and message Claude writes only says what's here, so it never claims something your product doesn't do.`
- [ ] **Step 5:** Run `npx tsc --noEmit && npx vitest run && npx next build`. Expected: no type errors, all tests pass, build succeeds.
- [ ] **Step 6: Commit** both files: "New launch starts with your product link".
