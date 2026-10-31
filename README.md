# Launch Agent

Connect the tools you launch with, set a launch date, and wake up to a launch that is already running.

Launch Agent is a B2B tool for teams shipping a product, a feature or an event. It turns a launch into a day by day plan across your tools, drafts every piece the night before it is due, and puts it in a morning queue for you to approve. Approved work goes out on time without anyone doing it by hand.

## How it works

1. **Create a launch.** What you are launching, who it is for, the goal, the date, your contacts and the tools to use.
2. **Get a plan.** The agent builds a schedule of posts, emails, calendar events, team messages and clip plans from now until a few days after launch. With an Anthropic API key Claude plans it. Without one, a starter playbook does.
3. **The night shift.** Every night at 2 AM (workspace time) the agent drafts everything due in the next 48 hours. Emails are written per contact.
4. **The morning queue.** Approve, edit or skip each draft. Approved items go out at their scheduled time.
5. **Trust levels.** Any tool can be set to send without asking. Those drafts skip the queue.

## Tools

| Tool | What the agent does | How it connects |
| --- | --- | --- |
| Gmail | Personal outreach to your contacts | Google OAuth. Sends after approval, or saves a draft when there is no recipient |
| Google Calendar | Launch milestones, war room, partner calls | Google OAuth |
| Slack | Kickoff, launch eve checklist, launch day callouts, recap | Incoming webhook |
| Discord | Community teasers and announcements | Channel webhook |
| X, LinkedIn | Teasers, countdown, announcement, follow ups | One tap publishing: approved posts open the composer with the text filled in |
| Instagram, TikTok | Clip plans with hook, shot list and caption | One tap publishing with a ready caption |

Tools without an open posting API use one tap publishing instead of fragile automation. Tools that are not connected are simulated in demo mode, so the full loop works on day one.

## Run it locally

Requires Node 20.9 or newer.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000, create a launch, then press **Run the night shift now**.

Everything works without any keys. The database is a local SQLite file in `.data/`, created on first run.

### Use Claude for plans and drafts

Set `ANTHROPIC_API_KEY` in `.env.local`. The default model is `claude-sonnet-5-5`. Change it with `ANTHROPIC_MODEL`.

### Connect Gmail and Google Calendar

1. In Google Cloud, create an OAuth client of type Web application.
2. Add `{APP_URL}/api/connect/google/callback` as an authorized redirect URI.
3. Enable the Gmail API and the Google Calendar API.
4. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, then use **Connect with Google** on the Tools page.

### Connect Slack and Discord

Create an incoming webhook (Slack) or a channel webhook (Discord) and paste the URL on the Tools page.

## Scheduling

`GET /api/cron/tick` runs every hour. It sends approved work that is due and starts the night shift once per night at the workspace's chosen hour. On Vercel, `vercel.json` already schedules it. Set `CRON_SECRET` and Vercel sends it as a bearer token.

Anywhere else, call the endpoint hourly with `Authorization: Bearer $CRON_SECRET`, or run the scripts:

```bash
npm run overnight   # run the night shift now
npm run dispatch    # send approved work that is due
```

## Deploy

1. Create a [Turso](https://turso.tech) database and set `DATABASE_URL` and `DATABASE_AUTH_TOKEN`.
2. Set `ENCRYPTION_KEY` (`openssl rand -hex 32`), `CRON_SECRET`, `APP_URL` and `DEMO_MODE=false`.
3. Deploy to Vercel. Migrations run on first request.

**Do not deploy publicly yet.** There is no sign in. See the roadmap.

## Safety

* Nothing goes out without approval unless you set that tool to send without asking.
* Emails only go to addresses on the launch's contact list. Anything else becomes a Gmail draft.
* Tool credentials are encrypted at rest with AES 256 GCM.
* Webhook URLs must match the tool's own host, so the server never posts to arbitrary URLs.
* Drafts cannot inject email headers. Edits from the browser cannot change recipients.
* Each task and each send is claimed in the database first, so overlapping runs never double post.

## Project layout

```
src/
  app/                 pages, server actions, API routes
    page.tsx           morning queue
    launches/          launch list, new launch form, launch timeline
    integrations/      tools and workspace settings
    api/cron/tick      hourly scheduler entry point
    api/connect/google OAuth start and callback
  lib/
    agent/             planner, drafter, night shift, dispatcher, starter playbook
    integrations/      tool catalog, Google APIs, executors
    db/                Drizzle schema and client
  components/          UI
drizzle/               SQL migrations
scripts/run.ts         command line runner
```

## Development

```bash
npm test            # unit tests
npm run typecheck
npm run db:generate # after changing src/lib/db/schema.ts
```

## Roadmap

* Sign in, teams and roles, one workspace per company
* Billing
* Direct posting for X and LinkedIn through their APIs
* Clip rendering from raw footage
* Launch day dashboard with live numbers from each tool
* Reply tracking so follow ups skip people who already answered
* More tools: HubSpot, Notion, Product Hunt, YouTube, Mailchimp
