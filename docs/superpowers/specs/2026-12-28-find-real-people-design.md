# Find real people

## Why
A founder with a consumer app pressed Find people for me and got no real users. The old search only used web search, its prompt also asked for businesses, and nothing checked that a result was one person, was recent, or had said anything about the problem.

## Goals
- Every person shown said, in their own words and recently, that they have the problem.
- Read every network whose official API lets an app search what people post.
- Look through public posts on the networks that have no such API, Facebook groups first, without breaking their rules.
- Each search gets closer to what the founder means by a real user.

Not a goal: fake logins, scraping, or sending anything by itself.

## Approaches
1. A stricter prompt for web search only. Quick, but web search rarely reaches social posts and often returns articles.
2. Read posts through official APIs, plus web search, with checks in code (picked).
3. Buy data from a scraping service. Reaches Facebook and Reddit, but breaks their terms and costs money for every search.

## How it works
1. Plan: Claude decides if users are people or businesses, writes the phrases they type about their own life, and picks the sites where they write.
2. Read, all at the same time: the networks with an official search (Hacker News and Mastodon always, Bluesky and Threads with an account, X when the owner pays for it), up to 8 sites through Claude's web search, and the open web.
3. Judge: Claude picks posts by number. Code takes the link, name and date from the network, checks that the quote is in the post, and drops guesses.
4. Web results need a quote, a date within a year and a page that could be one person. Ignita opens the page and drops it when the quote is not there.
5. The best 10 go to Sales with their quote. A private person's email is not looked up.

## Sites without an official search
Facebook, LinkedIn, TikTok, Quora and most forums do not let an app search what people post. Claude's web search can be limited to one site, and it only returns public pages it is allowed to read. `places.ts` lists 21 sites where a trial search returned posts by real people. Facebook groups are searched every time, and Claude picks up to 7 more by who writes there and in which language. X and Bluesky are on the list too, and are skipped when Ignita reads them directly.

- One call to the fast model per site, 3 searches each, so a site that fails cannot stop the others.
- A post counts only when the search returned its link and the link is a post, not a profile, shop or topic page.
- X, Bluesky, LinkedIn and TikTok links hold the exact time of the post. For other sites Ignita opens the page, checks the words and reads the date. Anything over a year old is dropped.
- When a page cannot be opened, as on Facebook, the person ranks lower, the note says when no date was shown, and Ignita asks the founder to read the post first.

Not covered: private Facebook groups, and Reddit, Threads and Instagram, which the web search cannot read. Sales opens those searches in the browser, and the founder pastes what they see. Claude picks the real people from the paste, and code checks that each quote and link was in it.

Left out: YouTube comments (its rules limit storing them and what may be made from them), Stack Exchange (blocks the search) and GitHub issues (writing to people there is spam).

## Learning
"A real user in your own words" and "Not a real user" are saved per product and given to every later search. A wrong person never comes back.

## Cost
One run takes one Claude action plus one for each first message, as before. Reading posts, judging them and searching the web are not charged to the customer. Web searches cost the owner 1 cent each: at most 24 on sites, plus 4 to 8 on the open web. X reads at most 50 posts a run, and looks up names only for people who were picked.
