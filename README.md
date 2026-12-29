# Ignita

**Claude manages your launch for you.** Connect your tools, say what you are launching, and Claude plans it, prepares it and ships every post, email and invite. It runs in the cloud, so your launch keeps going with your laptop closed. You approve what goes out.

Ignita is a B2B website. Teams sign up, invite teammates, connect their tools, and run every launch from one queue.

## How it works

1. **Tell Claude what you are launching.** Type a sentence on the new launch page, or ask in Ask Claude. Claude fills in the setup.
2. **Claude builds the plan and the readiness checklist.** Every post, email, invite, listing and team message, day by day, for one of five launch types. It works back from the number in the goal and plans for the tools that are connected, starting with the ones that bring users: Facebook, Instagram, TikTok, Reddit, Gmail, X, LinkedIn and Product Hunt, with Buffer, Postiz, Mailchimp and Canva behind them.
3. **It drafts ahead, every hour, in the cloud.** Claude writes what is coming up within the lookahead window, one personal email per contact, with tracked links, finished Canva designs and CapCut scripts.
4. **You approve. It goes out on time.** Approve, edit, rewrite or skip. Approved work goes out at its time, outside quiet hours. Your team gets a chat alert when drafts wait.

## Features

**Claude at the center**
* Ask Claude: a launch manager that reads and changes your launches with tools. It sets up launches, moves dates, adds tasks, ticks off the checklist and drafts on request. It never approves or sends.
* Quick start: describe a launch in a sentence and Claude fills in the setup
* Claude plans every launch and writes every draft. Rewrite any draft with one instruction.

**Always on**
* Cloud agent runs every hour, laptop open or closed
* Agent status with last run and run history
* Lookahead window: 24, 48 or 72 hours
* Quiet hours so nothing sends at night
* Pause all sending with one switch
* Approve or deny each draft from Slack, or get a one line alert in Teams, Discord or Telegram

**Planning**
* Launch types with their own playbooks: product, feature, event, app release, funding news
* Add your own tasks to any plan
* Edit or remove planned tasks
* Move the launch date and the plan moves with it
* Duplicate a launch
* Launch readiness checklist, sent to Linear or published to Notion

**Writing**
* Brand voice and banned words for the workspace
* Sender name fills email sign offs
* Launch link fills every [link] with a tracked link
* Rewrite any draft with one instruction
* Checks before approval: placeholders, length limits, banned words

**Queue**
* Every draft says why it helps the goal
* Shows which tools Claude writes for and which are worth connecting next
* Approve or skip in bulk
* Filter by launch and tool
* Reschedule any item
* Pull an approved item back for review

**Team**
* Invite and manage teammates with roles
* See who approved or skipped each item
* Switch between workspaces

**Contacts**
* Contact book with groups and CSV import
* Do not contact list, enforced at draft and send time
* Notes per contact used to personalize emails

**Content creation**
* Canva: Claude makes the design for each visual post, clip, listing and newsletter in the customer's own Canva, with the words on it. The picture goes out with the post, and changes made in Canva can be brought back. Without Canva connected, the same design is a download that Canva opens
* CapCut: every clip comes with a script and an SRT caption file
* Photo studio: frame, adjust and brand one photo for eight channel sizes, in the browser

**Results**
* Tracked links with UTM tags and clicks per channel
* Launch report
* Goal tracker with a chart, synced from Stripe or Plausible
* Calendar feed and CSV export of the plan

## Tools (43)

| Category | Tools | How it works |
| --- | --- | --- |
| Email | Gmail, Outlook, Resend | Sends for you. Gmail and Outlook replies show up in the Inbox |
| Calendar | Google Calendar | Books events and invites |
| Customer chat | Messenger | Messages to your Facebook Page show up in the Inbox with an answer written |
| Team chat | Slack, Microsoft Teams | Posts for you |
| Community | Discord, Telegram | Posts for you |
| Social | Bluesky, Mastodon | Posts for you |
| Social | X, LinkedIn, Threads, Facebook Pages, Pinterest | Posts for you once signed in, one tap publishing before that |
| Social | Postiz, Buffer | Posts to every account linked there |
| Video | Instagram, TikTok, YouTube Shorts | Posts the finished video once signed in, or gives you the caption, Canva design and CapCut script |
| Launch sites | Product Hunt, Hacker News, Reddit | Listing written, submit page opened |
| Blog | WordPress, DEV, Medium | WordPress and DEV drafts created for you, Medium ready to paste |
| Newsletter | Mailchimp | Campaign drafts created for you |
| Creative | Canva, CapCut | Designs and edit scripts for drafts |
| Planning | Notion, Linear, Trello, Asana, ClickUp | Plan published, checklist turned into tasks |
| Sales | HubSpot, Airtable, Google Sheets | People from Sales added and kept up to date |
| Automation | Zapier, Make, n8n | Every sent item forwarded, so you can reach any other app |
| Results | Stripe, Google Analytics, Plausible, Calendly | Goal tracker numbers |

Tools without an open posting API use one tap publishing instead of fragile automation. Tools that are not connected are simulated in demo mode. Messenger, Outlook, Google Sheets and Google Analytics stay hidden until the server has what they need, see `.env.example`.

## Run it locally

Requires Node 20.9 or newer.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000, create a workspace, set up a launch, then press **Run the agent now**. Everything works without any keys. Add `ANTHROPIC_API_KEY` to switch Claude on.

## Deploy

1. Create a [Turso](https://turso.tech) database. Set `DATABASE_URL` and `DATABASE_AUTH_TOKEN`.
2. Set `APP_URL`, `ANTHROPIC_API_KEY`, `ENCRYPTION_KEY` (`openssl rand -hex 32`), `CRON_SECRET` and `DEMO_MODE=false`.
3. Import the repository into [Vercel](https://vercel.com/new) and add the variables. Migrations run on first request.
4. Make the agent run every hour. Vercel's free plan only allows daily cron jobs, so either:
   * use the included GitHub Action: add the repository variable `APP_URL` and the secret `CRON_SECRET`, or
   * on Vercel Pro, change the schedule in `vercel.json` to `0 * * * *`.
5. Optional: Google OAuth (Gmail, Calendar) and Canva Connect keys. Redirect URLs and the Canva scopes are shown on the Tools page. Canva reviews an integration before every customer can connect it.
6. Optional: `SIGNUPS_SLACK_WEBHOOK_URL`, the link of a Slack channel that gets a message for every signup, first launch and payment.

## Safety

* Nothing goes out without approval unless you set that tool to send on its own.
* Emails only go to people on the launch's contact list, never to anyone on the do not contact list.
* Passwords hashed with scrypt. Sessions and invites stored as hashes. Sign in attempts are rate limited.
* Tool credentials encrypted at rest with AES 256 GCM and never sent to the browser.
* Webhook URLs must match the tool's own hosts, so the server never posts to arbitrary URLs.
* Taps in Slack are checked with Slack's signature, must come from the Slack the team connected, and only count from people on the team.
* Drafts cannot inject email headers. Browser edits cannot change recipients.
* Every task and send is claimed in the database first, so overlapping runs never double post.
* CSV exports neutralize spreadsheet formulas.

## Project layout

```
src/
  app/
    page.tsx              public landing page
    login, signup, join   accounts and invites
    app/                  the product: queue, agent, Ask Claude, launches, contacts, studio, tools, team, settings
    actions/              server actions
    api/                  scheduler, OAuth, calendar feed, CSV export
    r/[code]              tracked link redirects
  lib/
    agent/                runner, planner, drafter, playbooks, dispatcher, alerts, Claude manager, rewrite, report
    integrations/         tool catalog and clients for every tool
    accounts.ts           users, sessions, invites, members
    db/                   Drizzle schema and client
drizzle/                  SQL migrations
.github/workflows/        hourly agent trigger
```

## Development

```bash
npm test            # unit tests
npm run typecheck
npm run agent       # run the agent once for every workspace
npm run db:generate # after changing src/lib/db/schema.ts
```
