# Marketplace searches: Shopee, Lazada and TikTok

Approved by Otto on 22 December 2026, before the FastShip call on 23 December.

## Why

CONNEX sells to Thai online sellers, and most of them sell at home on Shopee, Lazada and TikTok Shop before they ship abroad. Ignita's Sales tab can only search X, LinkedIn, Hacker News, Bluesky, Reddit and Google, so a team like FastShip's cannot reach those sellers from Ignita. It should be live for the call.

## Goals

- Find where they are can suggest ready searches on Shopee, Lazada and TikTok.
- Claude suggests them only when the buyers are people who sell online in Thailand, and searches in Thai for the products those sellers carry.
- Each search opens the site's own search on the Thai site, in a new tab, like the other ready searches.
- A Shopee or Lazada shop link pasted into Sales is treated as a page Ignita cannot read, so the first message is written from what the team adds about the shop.

## Non goals

- Ignita finding sellers by itself or adding them to Sales (part of the planned auto finding).
- Messaging sellers inside Shopee, Lazada or TikTok.
- Marketplaces outside Thailand.

## Approaches

1. Ready searches on the marketplaces (picked). Fits how Find where they are works today, ships the same day, and costs nothing per search.
2. Ignita finds sellers itself with Claude web search and adds them to Sales. Matches the planned auto finding but takes days, and the team still sends every message. Left for that build.

## Decisions

- New search places: `shopee`, `lazada`, `tiktok`, shown as Shopee, Lazada and TikTok.
- Links: `https://shopee.co.th/search?keyword=<q>`, `https://www.lazada.co.th/catalog/?q=<q>`, `https://www.tiktok.com/search?q=<q>`. TikTok Shop has no web shop search in Thailand that could be confirmed, so TikTok's own search stands in.
- Marketplace search boxes look for products, so their queries lose quotes and minus words and keep at most three words.
- Shopee and Lazada pages only load with JavaScript: a plain fetch gets an empty app shell or the site's menus. Every Shopee and Lazada domain joins the sites Ignita cannot read (TikTok is already there), with wording that says the page only loads in a browser rather than that it needs a login.

## Left to the builder

The exact wording of Claude's instructions and of the hint, within the rules above.
