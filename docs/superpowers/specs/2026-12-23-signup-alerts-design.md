# Signup alerts in Slack

## Intent
Otto runs Ignita alone and wants one Slack for managing it. He should know the moment someone joins, starts their first launch or pays, so he can write to them while they are still setting up. Today he only finds out by opening the Online page.

## Approaches
1. The Slack link for his #signups channel is a server setting, and each event posts to it. Chosen: smallest change, and it works like the other server settings.
2. A connect button on the Online page that signs in to Slack and stores the link. Rejected for now: more screens and storage for one person.
3. The 5 minute scheduler looks for new people and posts. Rejected: up to 5 minutes late, when the point is to catch people while they are there.

## Behaviour
- Someone signs up, with a password or Google: name, company, email. Google only gives an email, so the company line is left out when it was made up from it.
- Someone joins a team from an invite: name, email, whose team.
- A workspace's first launch, once Claude has planned it: name, date, link, who.
- A new paid plan: workspace, plan, monthly or yearly, free months first if any, who.
- Each is posted once, even when Stripe sends the same purchase several times.
- Renewals, plan switches and cancellations are not posted.
- Slack being slow, down or not set up never stops a signup, launch or payment. The problem is logged.
- What people type is shown as typed. It cannot mention everyone in the channel or fake another line.
- Nothing from Gmail is sent. The privacy page says Slack gets these messages.

## Non goals
Approving drafts inside Slack for customers (next), emails to new people, cancellation alerts.
