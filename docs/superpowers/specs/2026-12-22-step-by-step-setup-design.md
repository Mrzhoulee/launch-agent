# Step by step setup

Approved by Otto on 2026-12-22 ("build it now and put live").

## Why

Launch day feedback on Product Hunt. Valentina, relaunching an app that has been live for a year, had to ask her own Claude to fill in New launch: two ways to start on one page, no launch type for a relaunch, and Goal and Goal number asking for the same thing. What she valued most was Claude's outside read of her landing page ("Not clear on your page"), which today only appears after a launch exists. Two of four new users on launch day left New launch without creating anything.

## Goal

A new user goes from sign up to a plan through five short screens, and sees Claude's read of their page before they commit:

1. Your link.
2. Your situation: pick one, or tell Claude in your own words.
3. Date, only when the situation has one.
4. Claude reads your product: what it does, who it is for, features, pricing, "Not clear on your page", then the name, description, audience and one goal field to check.
5. Tools: Claude's picks are ticked, Connect opens the Tools page in a new tab, then Create my plan.

Non goals: changing how plans are built, the Tools page itself, or the launch page.

Anti goals: losing what the user typed when they connect a tool; Claude inventing product claims; a second way to start on the same screen.

## Approaches

1. **One screen per step, state in the browser, launch created at the end (picked).** Connect opens in a new tab so nothing is lost. Smallest change that gives the flow Otto described.
2. Save a draft launch on the server after each step. Survives reloads, but adds a draft state and clean up for little gain.
3. Reveal sections of the existing form one at a time. Still feels like the long form she complained about.

## Design

- **Where:** New launch (`/app/launches/new`) becomes the setup. The full form stays at `/app/launches/new?manual=1`, linked once from step 1 as "Prefer the full form?". When Claude is unavailable the full form shows, as today. A workspace that has never had a launch is sent from `/app` to the setup, so new sign ups land on it.
- **Situations** (step 2), each with its launch type and whether it asks for a date: Launching something new (product, date); Relaunching a live product, "like coming back to Product Hunt with a new version" (relaunch, date); Launching on Product Hunt (product, date, Product Hunt ticked in step 5); Getting more users (growth, no date); Finding customers to sell to (growth, no date); Shipping a big update (feature, date); Releasing a mobile app (app, date); Hosting an event or webinar (event, date); Announcing funding (funding, date). Below them, "Or tell Claude in your own words". With only words, Claude picks the type and the date step shows as optional.
- **Date** (step 3): min today, default two weeks out. Skipped for no date situations, which start today.
- **Claude's read** (step 4): one Claude call returns the setup (name, product, audience, goal, tools) and the product brief (summary, what it does, who it is for, features, pricing, call to action, up to four gaps). The picked type and date override Claude's. If the page cannot be read, the error says why and the user can go back or tell Claude about the product; with words, it fills from those and shows no brief. The description hint: "Check this in your own words. Every post and message Claude writes only says what's here." One Goal field; its first number becomes the goal tracker's number.
- **Tools** (step 5): the same tool list and statuses as today, Claude's picks ticked (Product Hunt too for that situation), locked tools not tickable. Not connected tools show Connect, which opens Tools in a new tab; statuses refresh when the user comes back to the tab. Create my plan creates the launch with the brief already read, so the page is not read twice, and opens the launch.
- **Relaunch** becomes a launch type everywhere types are listed, with its own planning guidance, checklist, outreach and assets. Stored as text, no migration.
- **One goal field** in the full form too: Goal number goes; the number comes from the goal text.
- Copy has no em dashes.

## Left to the builder

Exact spacing and styles, matching the existing form; the situation card layout.
