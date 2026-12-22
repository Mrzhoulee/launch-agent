# Find emails for everyone in To send

## Intent
Otto: "make it scan for email in each of the sales to send and make ignita claude draft a task to send email", then "make it find email for every".
Every person in Sales To send gets an email search. Each email found becomes a Claude written email in the Queue (a task to approve). Approving sends it from Gmail through Sales, so follow ups, reply tracking and the 20 a day cap keep working.

## Approaches
1. Sales only: switch the person to email and use the Sales send button. Rejected: he asked for a task in the Queue.
2. A plain Queue email sent by the generic Gmail path. Rejected: no follow ups or reply tracking, Sales still shows the person as To send, so it can go out twice.
3. A Queue item linked to the Sales person that sends through Sales. Chosen.

## Behaviour
- Who: every To send person (stage draft) that has no email, plus email people with no Queue item yet. Each is searched once.
- Start: a Find emails button on To send, and Find people for me queues everyone it adds. One press works for about 160 seconds; the scheduler (every 5 minutes) finishes the rest, so every person gets checked.
- Finding: their own page first (mailto links, plain text, Cloudflare protected and [at] written emails). Then Claude web search, at most 5 searches, and it must give the page that shows the email. Ignita opens that page: when the page loads and does not show the email, the email is dropped. When the page cannot be opened, the email is kept and the note "Email found on <link>" lets Otto check it. Platform emails (eBay, Etsy, Shopify and so on), noreply and example addresses are skipped. Emails are never guessed.
- Found: save the email, Claude rewrites the message as an email with a subject, then add the task "Email <name>" and its Queue item. It always waits for approval, whatever the trust setting.
- Kept in step: Sales edits update the waiting Queue item, sending from Sales closes it, deleting the person removes it.
- Status per person: queued, working, found or none, with the time it was set. Work left in working for 15 minutes is picked up again. A failed person goes back to queued.
- Sales shows: Looking for their email, No public email found, Email waiting in your Queue.

## Non goals
Guessing addresses like info@domain, sending without approval, LinkedIn or X messages.
