# Admin page

Asked for by Otto on Dec 24, 2026: "check which user used how many actions, did what on when, api credits used and other activity details, simply an admin page for ignita".

## What he gets

One page at /app/admin that only he can open, from his own account (OWNER_EMAIL) or from admin@ignita.dev, which he asked to add. ADMIN_EMAILS is not enough here, because these pages show every customer and sign up does not check that an email is really yours. Everyone else gets the normal not found page. The link is next to Sign out, where it is always in view, and last in the menu row on a phone.

1. **This month at a glance:** people and how many are new, Claude actions, API credits used this month and today, and who is online.
2. **People:** one row per company with its people, actions used and left, API credits, launches running, last seen and plan. Most actions first. With more than one person in a company, each person also gets their own actions and credits.
3. **What the credits went on:** each thing Ignita uses Claude for, with how many actions and dollars.
4. **Latest activity:** who did what and when, across everyone, for the last 7 days.

Clicking a person opens /app/admin/<user id>: their company, plan and launches, what they used Claude for, and their last 30 days, day by day. When they are the only one in the company, all of its Claude work counts as theirs. The same Claude lines also show on Online now, which uses the same history.

## What was missing

Ignita already saves actions per company per month (`usage`), an activity log, page visits, sign ins and chats. It never saved what a Claude call cost or who asked for it. A new table `claude_calls` holds one row per call: company, person, what for, model, tokens, web searches and cost.

- One call is one Claude action, so counting rows counts actions.
- The person is whoever is signed in on the request that made the call. Scheduled runs have nobody signed in, so those count as Ignita working on its own.
- The cost uses Anthropic's list prices from platform.claude.com/docs/en/about-claude/pricing, read on Dec 24, 2026. A model without a known price keeps its tokens and shows no cost, never a wrong one.
- Saving a call can never break the feature that made it.

## Limits

- Costs start when this goes live. Actions for earlier days this month still show per company.
- The credit balance is only in the Claude Console. The API key Ignita has cannot read it, so the page links there.
- What people type to Claude is not shown, only that they chatted.

## Approaches

1. **One row per call, priced when it happens (picked).** Exact per person, and later price changes do not rewrite the past.
2. Anthropic's usage reports: exact totals, but no idea which Ignita user caused them, and they need a separate admin key.
3. Guess from actions times an average: no new table, but a plan with 40 searches and a one line rewrite would look the same.

## Steps

1. Prices and cost of a call, with tests.
2. The table, saving each call and who asked, with tests. Every place that asks Claude names what it is for.
3. The numbers for the page, with tests.
4. The two pages, the menu link for Otto only, and the privacy line.
