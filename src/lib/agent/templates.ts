import { firstName } from "../contacts";
import type { Launch, Task } from "../db/schema";
import { addDays, formatDay } from "../time";
import type { ActionKind, ActionPayload, Contact, IntegrationId } from "../types";

/**
 * The starter playbook and its copy. Used when no Anthropic API key is set, so the
 * whole product works out of the box. With a key, Claude plans and writes instead.
 */

type Brief = Pick<Launch, "name" | "product" | "audience" | "goal" | "launchDate">;

type Ctx = {
  name: string;
  /** Product description as a full sentence. */
  product: string;
  /** Audience, ready to use mid sentence. */
  audience: string;
  goal: string;
  day: string;
};

function ctx(launch: Brief): Ctx {
  return {
    name: launch.name.trim(),
    product: sentence(launch.product),
    audience: midSentence(launch.audience.trim().replace(/[.!]+$/, "")),
    goal: launch.goal.trim().replace(/[.!]+$/, ""),
    day: formatDay(launch.launchDate),
  };
}

function sentence(text: string): string {
  const t = text.trim();
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

/** "Finance leads" becomes "finance leads", but "B2B founders" stays as written. */
function midSentence(text: string): string {
  return /^[A-Z][a-z]/.test(text) ? text[0]!.toLowerCase() + text.slice(1) : text;
}

type RawTask = { offsetDays: number; time: string; channel: IntegrationId; kind: ActionKind; title: string; brief: string };

export function playbook(launch: Brief): RawTask[] {
  const c = ctx(launch);
  const t = (offsetDays: number, time: string, channel: IntegrationId, kind: ActionKind, title: string, brief: string): RawTask => ({
    offsetDays,
    time,
    channel,
    kind,
    title,
    brief,
  });
  return [
    t(-14, "09:00", "linkedin", "post", "Founder note on the problem", `In the founder's voice, name the problem ${c.audience} live with and hint that something is coming on ${c.day}. No reveal yet.`),
    t(-14, "09:30", "x", "post", "Teaser post", `Short teaser for ${c.audience}: something new lands ${c.day}. Build curiosity without naming features.`),
    t(-12, "10:00", "slack", "message", "Team kickoff", `Kick off with the team: launch date ${c.day}, the goal (${c.goal}), and owners for each channel.`),
    t(-10, "10:00", "gmail", "email", "Early access invite", `Personal note to each contact offering early access to ${c.name} before ${c.day}. Ask for a reply to get in.`),
    t(-10, "11:00", "google_calendar", "event", "Launch day war room", "Book a team block on launch day morning to watch signups and reply to people fast."),
    t(-7, "18:00", "discord", "message", "Community heads up", "Tell the community the launch date and what they get on day one."),
    t(-7, "12:00", "instagram", "clip", "Behind the scenes clip", `A 20 second look at the team building ${c.name}.`),
    t(-5, "12:00", "tiktok", "clip", "The problem in 15 seconds", `Show the pain ${c.audience} feel today, then tease that a fix lands ${c.day}.`),
    t(-3, "09:00", "x", "post", "Three days to go", `Countdown post with one concrete reason ${c.audience} will care.`),
    t(-3, "09:00", "linkedin", "post", "Why now", `Why this matters to ${c.audience} right now and what changes on ${c.day}.`),
    t(-2, "10:00", "google_calendar", "event", "Partner preview call", "Invite contacts to a short walkthrough before launch."),
    t(-1, "09:00", "gmail", "email", "Tomorrow reminder", `Short personal reminder to each contact that ${c.name} goes live tomorrow.`),
    t(-1, "17:00", "slack", "message", "Launch eve checklist", "Checklist for tomorrow: who posts where, who answers questions, where to report problems."),
    t(0, "08:00", "x", "post", "Launch announcement", `${c.name} is live. What it does for ${c.audience} and where to try it.`),
    t(0, "08:00", "linkedin", "post", "Launch announcement", `Announce ${c.name}: the problem, the solution and a clear call to try it.`),
    t(0, "08:30", "gmail", "email", "We are live", `Tell each contact ${c.name} is live today, with one clear next step.`),
    t(0, "08:30", "discord", "message", "We are live", "Launch announcement for the community with the link and where to give feedback."),
    t(0, "09:00", "slack", "message", "Launch day callout", "We are live. Remind the team of their roles and where to share wins and problems."),
    t(0, "12:00", "instagram", "clip", "Launch day clip", `${c.name} in action in under 30 seconds.`),
    t(0, "12:00", "tiktok", "clip", "Launch day clip", "A fast demo that answers the problem from the teaser."),
    t(1, "10:00", "x", "post", "Thank you", "Thank everyone who showed up on launch day and invite people who missed it."),
    t(1, "18:00", "discord", "message", "Thank you", "Thank the community and ask what they want next."),
    t(3, "10:00", "slack", "message", "Launch recap", `Recap for the team: what worked, what did not, and next steps toward the goal.`),
    t(3, "10:00", "linkedin", "post", "What we learned", "Honest lessons from launch week for other founders."),
    t(5, "10:00", "gmail", "email", "Follow up", `Friendly check in with each contact on how ${c.name} is working for them.`),
  ];
}

const MAX_EMAILS = 25;

/** Copy for a playbook task. Falls back to plain, safe copy for anything else. */
export function playbookDraft(launch: Launch, task: Task): ActionPayload[] {
  const c = ctx(launch);
  const phase = task.offsetDays < 0 ? "before" : task.offsetDays === 0 ? "launch" : "after";

  switch (task.kind) {
    case "post":
      return [{ kind: "post", text: postCopy(task, c, phase) }];
    case "message":
      return [{ kind: "message", text: messageCopy(task, c, phase) }];
    case "email": {
      const { subject, body } = emailCopy(task, c, phase);
      const make = (contact: Contact | null): ActionPayload => ({
        kind: "email",
        to: contact?.email ?? "",
        toName: contact?.name ?? "",
        subject,
        body: `${contact ? `Hi ${firstName(contact)},` : "Hi,"}\n\n${body}\n\nBest,\n[Your name]`,
      });
      return launch.contacts.length ? launch.contacts.slice(0, MAX_EMAILS).map(make) : [make(null)];
    }
    case "event": {
      const warRoom = task.title === "Launch day war room";
      const preview = task.title === "Partner preview call";
      return [
        {
          kind: "event",
          title: warRoom ? `${c.name} launch day war room` : preview ? `${c.name} preview` : `${c.name}: ${task.title}`,
          description: warRoom
            ? `Watch signups, answer questions fast and share wins. Goal: ${c.goal}.`
            : preview
              ? `A short walkthrough of ${c.name} before it launches on ${c.day}. Bring questions.`
              : task.brief,
          date: warRoom ? launch.launchDate : addDays(task.dueDate, 1),
          time: warRoom ? "08:00" : "10:00",
          durationMinutes: warRoom ? 120 : 30,
          attendees: preview ? launch.contacts.map((x) => x.email) : [],
        },
      ];
    }
    case "clip":
      return [clipCopy(task, c, phase)];
  }
}

function postCopy(task: Task, c: Ctx, phase: string): string {
  const x = task.channel === "x";
  switch (task.title) {
    case "Founder note on the problem":
      return `For the last few months we have been heads down on a problem ${c.audience} know too well.\n\nOn ${c.day} we will show you what we built. If this is your world, follow along.`;
    case "Teaser post":
      return `Something new for ${c.audience} lands ${c.day}. Stay close.`;
    case "Three days to go":
      return `3 days until ${c.name}. Built for ${c.audience}. ${c.day}.`;
    case "Why now":
      return `Why we are launching ${c.name} now: ${c.audience} deserve better tools for this job.\n\n${c.product}\n\nIt goes live ${c.day}.`;
    case "Launch announcement":
      return x
        ? `${c.name} is live. Built for ${c.audience}. Try it today: [link]`
        : `Today we launch ${c.name}.\n\n${c.product}\n\nWe built it for ${c.audience}. If that is you, try it today: [link]\n\nThank you to everyone who helped us get here.`;
    case "Thank you":
      return `Thank you to everyone who showed up for ${c.name} yesterday. If you missed it, here it is: [link]`;
    case "What we learned":
      return `A few days after launching ${c.name}, here is what we learned:\n\n1. [Lesson]\n2. [Lesson]\n3. [Lesson]\n\nIf you build for ${c.audience}, I hope this helps.`;
    default:
      return phase === "launch"
        ? `${c.name} is live. Try it today: [link]`
        : phase === "before"
          ? `${c.name} lands ${c.day}. Built for ${c.audience}.`
          : `Thank you for an incredible launch of ${c.name}.`;
  }
}

function messageCopy(task: Task, c: Ctx, phase: string): string {
  switch (task.title) {
    case "Team kickoff":
      return `Kickoff: ${c.name} launches ${c.day}.\n\nGoal: ${c.goal}.\n\nThe agent drafts each piece the night before it is due and we approve in the morning queue. Reply here with the channel you own.`;
    case "Community heads up":
      return `Heads up: ${c.name} launches ${c.day}.\n\n${c.product}\n\nWe will post here first, so keep notifications on.`;
    case "Launch eve checklist":
      return `Launch eve checklist for ${c.name}:\n1. Social posts approved and scheduled\n2. Emails to contacts go out at 8:30\n3. Someone owns replies on each channel\n4. Report problems in this thread\n\nGoal: ${c.goal}.`;
    case "We are live":
      return `${c.name} is live.\n\n${c.product}\n\nTry it here: [link]\nTell us what you think in this channel.`;
    case "Launch day callout":
      return `We are live. ${c.name} is out.\n\nOwners, watch your channels and reply fast. Share wins and problems in this thread.\n\nGoal: ${c.goal}.`;
    case "Thank you":
      return `Thank you for an incredible launch day. What should we build next for ${c.name}? Drop ideas here.`;
    case "Launch recap":
      return `Launch recap for ${c.name}\n\nGoal: ${c.goal}\nResult: [numbers]\nWhat worked: [notes]\nWhat did not: [notes]\nNext steps: [owners]`;
    default:
      return phase === "launch" ? `${c.name} is live today. Try it here: [link]` : `${task.title}: ${c.name}, ${c.day}.`;
  }
}

function emailCopy(task: Task, c: Ctx, phase: string): { subject: string; body: string } {
  switch (task.title) {
    case "Early access invite":
      return {
        subject: `Early access to ${c.name}`,
        body: `We launch ${c.name} on ${c.day} and I wanted you to see it first.\n\n${c.product}\n\nIf you want early access, reply to this email and I will set you up this week.`,
      };
    case "Tomorrow reminder":
      return {
        subject: `${c.name} goes live tomorrow`,
        body: `Quick note: ${c.name} goes live tomorrow, ${c.day}.\n\n${c.product}\n\nI will send you the link first thing. Reply with any questions before then.`,
      };
    case "We are live":
      return {
        subject: `${c.name} is live`,
        body: `${c.name} is live today.\n\n${c.product}\n\nHere is the link: [link]\n\nIf you try it, I would love to hear what you think.`,
      };
    case "Follow up":
      return {
        subject: `How is ${c.name} working for you?`,
        body: `It has been a few days since ${c.name} launched. How is it working for you?\n\nEven a one line reply helps us a lot.`,
      };
    default:
      return phase === "launch"
        ? { subject: `${c.name} is live`, body: `${c.name} is live today.\n\n${c.product}\n\nHere is the link: [link]` }
        : { subject: `${c.name}, ${c.day}`, body: `${c.product}\n\nIt launches ${c.day}. Reply if you want to see it early.` };
  }
}

function clipCopy(task: Task, c: Ctx, phase: string): ActionPayload {
  const base = { kind: "clip" as const, lengthSeconds: 20 };
  switch (task.title) {
    case "Behind the scenes clip":
      return {
        ...base,
        hook: "This is what launch week looks like from the inside.",
        shots: ["Desk at night, screens on", "Team reviewing the product together", "Close up of the product doing its job", "End card with the launch date"],
        caption: `Building ${c.name} for ${c.audience}. Launching ${c.day}.`,
      };
    case "The problem in 15 seconds":
      return {
        ...base,
        lengthSeconds: 15,
        hook: `If you are one of the ${c.audience}, you know this feeling.`,
        shots: ["The frustrating way it works today", "A sigh, a shrug, a messy spreadsheet", "Text on screen with the launch date"],
        caption: `Something better lands ${c.day}.`,
      };
    case "Launch day clip":
      return {
        ...base,
        hook: `${c.name} is live. Here it is in 20 seconds.`,
        shots: ["Start on the problem", "Screen recording of the product solving it", "Founder to camera with one line on why", "End card with the link"],
        caption: `${c.name} is out today. Built for ${c.audience}. Link in bio.`,
      };
    default:
      return {
        ...base,
        hook: phase === "launch" ? `${c.name} is live.` : `${c.name} lands ${c.day}.`,
        shots: ["The problem", "The product solving it", "End card"],
        caption: phase === "launch" ? `${c.name} is out today. Link in bio.` : `Coming ${c.day}.`,
      };
  }
}
