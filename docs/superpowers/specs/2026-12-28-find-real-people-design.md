# Find real people

## Why
A founder with a consumer app pressed Find people for me and got no real users. The old search only used web search, its prompt also asked for businesses, and nothing checked that a result was one person, was recent, or had said anything about the problem.

## Goals
- Every person shown said, in their own words and recently, that they have the problem.
- Read every network whose official API lets an app search what people post.
- Cover the networks that do not allow it, like Facebook, without breaking their rules.
- Each search gets closer to what the founder means by a real user.

Not a goal: fake logins, scraping, or sending anything by itself.

## Approaches
1. A stricter prompt for web search only. Quick, but web search rarely reaches social posts and often returns articles.
2. Read posts through official APIs, plus web search, with checks in code (picked).
3. Buy data from a scraping service. Reaches Facebook and Reddit, but breaks their terms and costs money for every search.

## How it works
1. Plan: Claude decides if users are people or businesses, and writes the phrases they type about their own life.
2. Read: Hacker News and Mastodon always, Bluesky and Threads with an account, X when the owner pays for it. Web search runs at the same time for forums.
3. Judge: Claude picks posts by number. Code takes the link, name and date from the network, checks that the quote is in the post, and drops guesses.
4. Web results need a quote, a date within a year and a page that could be one person. Ignita opens the page and drops it when the quote is not there.
5. The best 10 go to Sales with their quote. A private person's email is not looked up.

## Where official search does not exist
Facebook, Instagram, LinkedIn and TikTok do not let an app search what people post, and Reddit needs a contract for business use. Sales opens those searches in the browser, and the founder pastes what they see. Claude picks the real people from the paste, and code checks that each quote and link was in it.

## Learning
"A real user in your own words" and "Not a real user" are saved per product and given to every later search. A wrong person never comes back.

## Cost
One run takes one Claude action plus one for each first message, as before. Reading posts, judging them and searching the web are not charged. X reads at most 50 posts a run, and looks up names only for people who were picked.
