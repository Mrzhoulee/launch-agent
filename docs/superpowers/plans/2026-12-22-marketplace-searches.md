# Marketplace Searches Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Find where they are can suggest ready searches on Shopee, Lazada and TikTok for Thai online sellers, and Shopee and Lazada shop links count as pages Ignita cannot read.

**Architecture:** Three new search places in the existing finder: the type list, the link builder, the cleanup of queries and Claude's instructions. The existing walled host check learns the Shopee and Lazada domains and says why they cannot be read.

**Tech Stack:** Next.js 16, React 19, TypeScript, vitest.

**Spec:** docs/superpowers/specs/2026-12-22-marketplace-searches-design.md

## Global Constraints

- Thai sites only: `shopee.co.th`, `www.lazada.co.th`; TikTok uses `www.tiktok.com/search`.
- Labels: Shopee, Lazada, TikTok.
- Copy: plain words, no em dashes or en dashes.
- Otto asked for this live before the FastShip call on 23 December: execute natively right after this plan.

## Review Focus

- Claude puts quotes or minus words in a marketplace query: they are removed, at most three words stay.
- A Thai query: the link encodes it and the three word limit counts space separated words.
- A Shopee or Lazada link on another country domain (`shopee.sg`, `lazada.com.my`): still treated as unreadable.
- A domain that only starts with the name (`shopeefans.com`): still readable.
- A product for non Thai buyers: Claude's instructions limit the marketplaces to buyers who sell online in Thailand.

---

### Task 1: Marketplace search places

**Files:**
- Modify: `src/lib/types.ts`, `src/lib/sales/finder.ts`, `src/components/sales.tsx`
- Test: `src/lib/sales/outreach.test.ts`

**Interfaces:**
- Produces: `SEARCH_SPOTS` gains `"shopee" | "lazada" | "tiktok"`; `searchUrl(where, query)` handles them; `cleanSearches` cleans their queries.

- [ ] **Step 1: Write the failing tests** in the "people finder" block:
  - `searchUrl("shopee", "ครีมกันแดด")` is `https://shopee.co.th/search?keyword=` + `encodeURIComponent("ครีมกันแดด")`.
  - `searchUrl("lazada", "honey")` is `https://www.lazada.co.th/catalog/?q=honey`.
  - `searchUrl("tiktok", "honey")` is `https://www.tiktok.com/search?q=honey`.
  - `cleanSearches` of `{ where: "shopee", query: '"ครีม กันแดด" ส่งออก ขายส่ง -ปลอม' }` gives query `ครีม กันแดด ส่งออก`.
  - `suggestSearches` with a fake `ask` returning a Lazada search keeps it, and the system prompt it sent mentions Shopee, Lazada and TikTok and Thailand.
- [ ] **Step 2: Run** `npx vitest run src/lib/sales/outreach.test.ts`. Expected: the new tests fail.
- [ ] **Step 3: Implement.** Add the three places to `SEARCH_SPOTS`, `SPOT_NAME` and the `SPOT` labels in the Sales component; add the three `searchUrl` cases; add `shopWords(query: string): string` (drops quotes and minus words, then `fewWords`) and use it in `cleanSearches` for the three places; add two lines to the `suggestSearches` system prompt: use them only when the buyers sell online in Thailand, and search in Thai for the products those sellers carry, in one to three words, with no quotes.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Ready searches on Shopee, Lazada and TikTok"`.

### Task 2: Shop pages Ignita cannot read

**Files:**
- Modify: `src/lib/sales/index.ts`, `src/components/sales.tsx`
- Test: `src/lib/sales/sales.test.ts`

**Interfaces:**
- Produces: `walledHost(link)` also returns Shopee and Lazada hosts on any country domain; `walledReason(host: string): string` returns `"only load in a browser"` for them and `"need a login"` for the rest.

- [ ] **Step 1: Write the failing tests:** `walledHost` returns `shopee.co.th`, `lazada.co.th` (for `https://www.lazada.co.th/x`), `shopee.sg` and `lazada.com.my`, and null for `https://shopeefans.com/x`; `createProspect` with a Shopee link and short notes throws a message containing `only load in a browser`; the research problem for a Shopee link with long notes reaches Claude's prompt with `only load in a browser`.
- [ ] **Step 2: Run** `npx vitest run src/lib/sales/sales.test.ts`. Expected: the new tests fail.
- [ ] **Step 3: Implement** the shop domain pattern `/(^|\.)(shopee|lazada)\.(co\.|com\.)?[a-z]{2,3}$/i`, use `walledReason` in both messages, and add the same domains to the Sales component's walled pattern so its hint shows.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Shopee and Lazada pages count as pages Ignita cannot read"`.

### Task 3: Check and ship

- [ ] **Step 1: Run** `npx tsc --noEmit`, `npx vitest run`, `npx next build`. Expected: no errors, all tests pass.
- [ ] **Step 2: Push** `git push origin main` and confirm ignita.dev serves the new build.
