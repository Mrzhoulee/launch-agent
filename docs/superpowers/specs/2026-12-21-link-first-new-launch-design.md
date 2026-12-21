# Link first New launch

Short design, approved by Otto on 2026-12-21 ("fix now").

## Why

On launch day a Product Hunt reviewer said the New launch form is too complicated: they expected the AI to read their site and fill it in, or smaller steps, and they did not see why their own words were needed. Two of the day's four new users (Wraywadee, John) opened New launch, stayed a while and left without creating a launch.

## Goal

A new user pastes only their product link. Claude reads the site and fills in every field. They check the filled form and create the launch. One line tells them why the product description must be in their own words.

Non goals: a multi screen wizard, new fields, changes to how the plan is built after the form is submitted.

Anti goal: Claude inventing claims about the product. It may only use facts from the product page and the person's notes.

## Approaches

1. **Link first quick start (picked).** The existing "Fill it in" box becomes a product link field plus an optional note (launch date, goal). Claude reads the page with the existing page reader and fills every field. The full form stays hidden until it is filled, with a "fill it in myself" way out. Smallest change that fixes both complaints, reuses `readPage` and `quickStart`.
2. **Multi step wizard.** One question per screen. Clearer, but far more UI and risk on launch day.
3. **Only add page reading to the current box.** Least work, but the long form still shows first, which is the complaint.

## Design

- New launch shows one box first: "Paste your product link and Claude fills in the rest", a link field, an optional "Anything your site doesn't say? Launch date, goal" note, and a Fill it in button. Below it, "Or fill it in yourself" reveals the full form.
- Fill it in reads the page (title, description, text), then fills name, type, product, audience, goal, goal number, date, link and tools from the page and the note only. A link without https:// gets it added.
- If the page cannot be read and there is no note, the box says why and asks for a sentence or two about the product in the note. With a note, it fills from the note alone.
- After a fill, the full form appears filled in, with "Claude filled this in from your site. Check each field, then create your launch."
- The product description hint explains why it must be theirs: every post and message only says what is written there, so check it in your own words.
- When Claude is not available, the full form shows straight away, as today.
- Still one Claude action per fill, as today.

## Left to the builder

Exact copy and spacing, matching the current form's styles.
