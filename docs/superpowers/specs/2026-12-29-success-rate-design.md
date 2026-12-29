# Success rate

## Why
Founders send messages and posts from Ignita but cannot see which ones work. Sales shows one reply rate for everything, and clicks sit on each launch's report. Nothing says what to do more or less of.

"Success rate" was read as: how well a customer's outreach and posts do, from numbers Ignita already has. The other readings were a score for how likely a launch is to succeed (an opinion, not a count) and the free product scan (already live).

## Goals
- One page, `/app/success`: reply rate by channel, fit and message score, clicks per post by tool, and what to change.
- Every number is counted. No estimates and no industry averages.
- Say "too few yet" instead of showing a percentage that would mislead.

Not a goal: likes and views (they stay on each network), or changing anything by itself.

## Approaches
1. Numbers only. Honest, but leaves the founder to work out what to do.
2. Numbers, plain rules for what to change, and a Claude review of the messages when asked (picked).
3. Let Claude write the whole page. Costs an action on every visit, and it could get a number wrong.

## How it works
- Replies come from Sales: people with a sent date, and `gotReply`, which Sales uses too, so both pages agree.
- A percentage needs 10 people. One group is called better than another only when Fisher's exact test puts luck at 5% or less, both for everyone and for people written to at least 3 days ago. Someone written to yesterday may still answer.
- Clicks come from the tracked link in each post. A post whose link was taken out counts as "no link", not as zero clicks. Simulated posts, calendar events and Sales emails are left out.
- Tools are compared once each has 3 posts, there are 20 clicks between them, and one gets twice as many per post.
- The review needs 3 replies and 5 messages with no answer after 3 days. It uses one Claude action, reads up to 15 of each, leaves out full names and email addresses, and is saved in `success_reviews`.
- Ask Claude has `get_success_rate`, which returns the same numbers and advice.

## Clicks by bots
X, LinkedIn, Slack and others open a link by themselves to show a preview. `/r/<code>` counted those as clicks. It now sends them on without counting. Clicks counted before this change stay as they are, because nothing recorded who made them.
