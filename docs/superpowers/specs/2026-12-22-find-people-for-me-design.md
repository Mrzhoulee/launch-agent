# Find people for me

Asked by Otto on 22 December 2026, after a prospect meeting where Ignita could only hand out search links.

## Why

Founders and teams expect Ignita to find customers itself. Today Sales only gives ready searches and the team picks every person by hand.

## Goals

- A "Find people for me" button in Sales, per launch.
- Claude uses web search to find up to 10 real people or businesses that fit the launch's audience, from pages its search returned.
- Each one is added to Sales with its link, a note on why they fit, and the first message written, through the existing add person flow.
- People already in Sales are skipped. An email is used only when it appears on their own page.

## Non goals

- A daily automatic run (next step if wanted).
- Sending on X, LinkedIn or Facebook. Email still goes out only after approval, as today.

## Approaches

1. Claude web search (picked, Otto chose it earlier over the paid X API). Finds public LinkedIn posts and profiles, Reddit, sites and shops. X posts are mostly missing from web search.
2. The paid X API. Rejected earlier by Otto.

## Decisions

- `askStructured` gets an optional web search (tool `web_search_20250305`, a cap on searches) and continues a paused turn.
- Channel per person: email when an email was found, LinkedIn for linkedin.com links, X for x.com and twitter.com, otherwise Other.
- One run costs one Claude action for the search plus one per person added.
- Web search must be turned on for the organization in the Claude Console; if it is off, the error is shown.
