import { FOUNDING, foundingActive, foundingPrice, usd } from "@/lib/billing/founding";
import { limitText, PLAN_IDS, PLANS, toolsText } from "@/lib/billing/plans";
import { CATALOG } from "@/lib/integrations/catalog";
import { liveTools } from "@/lib/integrations/live";

export { agentPrompt } from "@/lib/agent-prompt";

/** The setup guide served at /setup.md, written for AI agents rather than people. */
export function setupGuide(origin: string, now = new Date()): string {
  const tools = liveTools().map((id) => CATALOG[id].name);
  const offer = foundingActive(now);
  const plans = PLAN_IDS.map((id) => {
    const p = PLANS[id];
    const price =
      id === "free"
        ? "$0"
        : `$${p.monthly} a month or $${p.yearly} a year${offer ? ` (${usd(foundingPrice(p.monthly))} a month with code ${FOUNDING.code})` : ""}`;
    const limits = [
      `${limitText(p.launches)} ${p.launches === 1 ? "launch" : "launches"} at a time`,
      `${limitText(p.claudeActions)} Claude actions a month`,
      toolsText(p),
      `${limitText(p.seats)} ${p.seats === 1 ? "person" : "people"}`,
    ]
      .map((part, i) => (i ? part.charAt(0).toLowerCase() + part.slice(1) : part))
      .join(", ");
    return `- ${p.name}: ${price}. ${limits}. ${p.blurb}`;
  });

  return `# Ignita setup guide for AI agents

Ignita (${origin}) is a web app where Claude runs a founder's distribution. It plans posts, outreach emails, community replies and listings for their product, writes every draft, and sends a draft only after the founder approves it. It runs in the cloud every few minutes, so work goes out on time with the founder's laptop closed.

It runs in one of two ways:
- Launch plan: the product is launching soon. Claude plans every day around the launch date.
- Growth push: the product is already live. Claude plans four weeks at a time, then plans the next four.

Walk the founder through the steps below, in order.

## Rules for you, the agent

- The founder creates their own account and signs in to each tool themselves. Never type their passwords and never create accounts for them.
- Never approve a draft, turn on sending without asking, or start a paid plan unless the founder says yes in your conversation.
- Only state facts from this guide or from Ignita's own pages. Do not promise results.

## 1. Ask the founder

- The link to their product page.
- Whether it is launching soon, and the date, or already live.
- Who it is for.
- The goal, with a number if they have one: for example 300 signups in launch week, or 50 new trials a month.
- Which channels they use or want, for example X, LinkedIn, Reddit and email.

## 2. Create the account

Send the founder to ${origin}/signup. They can choose Continue with Google or sign up with email. It is free to start and needs no card.

## 3. Start the plan

After sign up, Ignita opens New launch (${origin}/app/launches/new).

- Quickest: write one or two sentences into "Describe your launch or product and Claude fills in the rest", for example: "Acme is a budgeting app for freelancers. Site is acme.com. Already live, goal is 50 new trials a month." Press Fill it in, then check every field with the founder.
- Or fill in the form: What are you planning? (Growth push when the product is live), Name, Launch date or Start date, What is your product?, Who is it for?, Product page link, Goal, and Tools Claude can use.
- Press Create launch and build the plan, or Start the growth push. Claude reads the product page and plans every day. This takes about a minute.

## 4. Connect tools

Open Tools (${origin}/app/tools) and have the founder connect the channels they chose. Each connection is their own sign in. For each tool they choose Ask me first, the default, or Send at its time without asking.

The ${tools.length} tools: ${tools.join("; ")}.

## 5. Approve the first drafts

The Queue (${origin}/app) lists every draft with the time it goes out. The founder approves, edits or skips each one. Approved work goes out at its time. Quiet hours hold sending overnight, and Settings (${origin}/app/settings) has a switch that pauses everything.

## Plans

${plans.join("\n")}
${offer ? `\nFounding offer: subscribe to any paid plan by ${FOUNDING.endsLabel} and code ${FOUNDING.code} takes ${FOUNDING.percentOff}% off for as long as the subscription runs. Ignita applies it at checkout.\n` : ""}
Upgrade in Billing (${origin}/app/billing). Every plan in detail: ${origin}/pricing

## Links

- Sign up: ${origin}/signup
- Sign in: ${origin}/login
- Privacy: ${origin}/privacy
- Terms: ${origin}/terms
`;
}
