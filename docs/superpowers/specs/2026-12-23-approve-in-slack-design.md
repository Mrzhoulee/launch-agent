# Approve drafts in Slack

## Intent
Customers should OK what Ignita wrote from the chat app they already have open. Today Slack only says how many drafts are waiting, so they still have to open the website. One tap keeps people using Ignita, and their coworkers see it working.

## Approaches
1. Send each draft through the channel link a customer already gives Ignita at sign in, with buttons that come back to Ignita. Chosen: no new permission, nothing new for customers to set up.
2. A full Slack bot that can also chat. Rejected for now: asks customers for more access, and it is a much bigger build.
3. One message listing every draft. Rejected: long drafts get cut off, and one tap should decide one draft.

## Behaviour
- Who gets it: workspaces that used Sign in with Slack. A pasted link belongs to the customer's own Slack app, so taps would never reach Ignita. Those keep the one line alert, and so does everyone until the server has `SLACK_SIGNING_SECRET`.
- Signing in to Slack turns the alerts on, unless they already picked another chat tool.
- Each new draft is one message: tool, task, launch, when it goes out, who it goes to, then the full text with Approve, Deny and Open in Ignita. At most 10 per run, soonest first, then one line with how many more wait in Ignita. Nothing is sent in quiet hours.
- No Approve button when it cannot be approved as it is (a blank to fill in, too long for the tool, a banned word) or when the text is too long to show whole. The message says why and links to Ignita. Nobody approves something they cannot read.
- Approve and Deny do what the website does. The buttons go away and the message says who decided and what happens next: when it goes out, that it went out with a link, or why it did not.
- A draft changed after it was sent to Slack is not approved from the old message. The message is replaced with the latest version and fresh buttons.
- A draft already handled on the website says so.
- Who can press: people on the Ignita team. Whoever signed in to Slack can at once. A teammate links their account once, through a private message only they see. Anyone else is told who to ask for an invite.
- Every tap is checked to come from Slack, from the same Slack workspace the draft was sent to, and from someone on the team at that moment.
- Customer replies read from Gmail are never sent to Slack.

## Non goals
Editing or rewriting in Slack, buttons in Teams, Discord or Telegram, a listing in Slack's Marketplace, opening Slack to the Free plan.
