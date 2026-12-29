# Launch success rate

## Why
Founders start a launch without knowing if it can work. They find out weeks later. The founder of Ignita asked for a score of how likely a launch is to succeed, before it starts, with what to fix.

## Goals
- A score out of 100 on each launch, with the reasons and the three things to fix first.
- Clear that it is Claude's opinion, not a measured number. What really happened is on Results and on the launch report.
- Every point can be traced to a check, and every fact Claude was given is on the page.

Not a goal: a percentage or odds, comparing with other companies' launches, or changing the launch by itself.

## Approaches
1. Ask Claude for one number. Quick, but nobody can tell where it comes from, and it moves on its own.
2. Claude scores eight checks by a rubric, and code averages them (picked). The product scan already works this way.
3. Learn it from past launches. Most honest, but Ignita has far too few finished launches.

## How it works
- Checks: real need, clear audience, clear offer, proof, reach, right places, a goal you can hit, ready in time. Each is 0 to 10. The score is their average times ten.
- Ignita counts what it knows: days left, steps per tool, the outreach list, people in Sales and replies, connected tools, checklist, prep kit, link. Claude also gets the launch, the product page brief and the plan.
- It cannot see followers, users or reviews, so it asks. What the founder types is marked as not checked.
- Claude may not invent numbers, averages or results of other launches, and may not write a percentage.
- "Up to N points" on a fix is arithmetic: what the score gains if that check goes to 10.
- It can be scored until launch day has passed. A growth push has no single day, so it can be scored at any time.
- One Claude action. Every score is kept in `launch_scores`, so the founder sees it move.
- It shows on the launch page, its own page and the list of launches. Ask Claude reads it with `get_launch`.
