import type { Metadata } from "next";
import Link from "next/link";
import { ReviewButton } from "@/components/success-review";
import { ToolChip } from "@/components/tool-chip";
import { requireWorkspace } from "@/lib/auth/session";
import { followUpsDue, syncProspectReplies } from "@/lib/sales";
import { successNumbers } from "@/lib/success";
import { adviceFor } from "@/lib/success/advice";
import { ENOUGH } from "@/lib/success/compare";
import { SETTLE_DAYS, type Group, type ToolRow } from "@/lib/success/numbers";
import { latestReview, reviewBlocked } from "@/lib/success/review";
import { formatDayTime } from "@/lib/time";

export const metadata: Metadata = { title: "Success rate" };
export const dynamic = "force-dynamic";

const count = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export default async function SuccessPage() {
  const { db, workspace } = await requireWorkspace();
  const now = new Date();
  await syncProspectReplies(db, workspace.id, now);
  const [numbers, due, review] = await Promise.all([successNumbers(db, workspace.id, now), followUpsDue(db, workspace.id, now), latestReview(db, workspace.id)]);
  const { outreach, posts } = numbers;
  const { all } = outreach;
  const advice = adviceFor(numbers, due);
  const blocked = reviewBlocked({ answered: all.replied, ignored: all.written - all.replied - outreach.mayStillAnswer });

  const tiles = [
    { label: "Written to", value: String(all.written) },
    { label: "Replied", value: String(all.replied) },
    { label: "Reply rate", value: all.rate === null ? "Too few yet" : `${all.rate}%` },
    { label: "Customers", value: String(outreach.customers) },
    { label: "Clicks on posts", value: posts.clicks.toLocaleString("en-US") },
  ];

  return (
    <div className="max-w-[920px]">
      <h1 className="text-[30px] font-semibold tracking-tight">Success rate</h1>
      <p className="mt-2 max-w-[64ch] text-[15px] leading-relaxed text-slate">
        What gets replies and clicks, and what to change. Every number is counted from what you sent. Nothing is estimated.
      </p>

      <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-[10px] border border-rule bg-white px-4 py-3 last:col-span-2 sm:last:col-span-1">
            <dt className="text-[13px] text-slate">{t.label}</dt>
            <dd className={`num mt-1 font-semibold ${/^\d/.test(t.value) ? "text-[22px]" : "text-[17px] leading-[33px]"}`}>{t.value}</dd>
          </div>
        ))}
      </dl>
      {outreach.mayStillAnswer > 0 ? (
        <p className="mt-3 text-[14px] text-slate">
          {count(outreach.mayStillAnswer, "person was", "people were")} written to in the last {SETTLE_DAYS} days and may still answer.
        </p>
      ) : null}

      <section aria-labelledby="change-heading" className="mt-10">
        <h2 id="change-heading" className="text-[20px] font-semibold tracking-tight">
          What to change
        </h2>
        {advice.length ? (
          <ol className="mt-4 grid gap-3">
            {advice.map((a) => (
              <li key={a.id} className="rounded-[10px] border border-rule bg-white px-5 py-4">
                <p className="text-[16px] font-semibold leading-snug">{a.title}</p>
                <p className="mt-1 text-[14.5px] leading-relaxed text-slate">{a.why}</p>
                {a.link ? (
                  <Link href={a.link.href} className="mt-2 inline-block text-[14px] font-medium underline underline-offset-4">
                    {a.link.label}
                  </Link>
                ) : null}
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-3 text-[15px] leading-relaxed text-slate">Nothing stands out yet. No channel, fit or message does clearly better than another so far.</p>
        )}
      </section>

      <section aria-labelledby="who-heading" className="mt-12">
        <h2 id="who-heading" className="text-[20px] font-semibold tracking-tight">
          Who answers
        </h2>
        {all.written === 0 ? (
          <p className="mt-3 text-[15px] text-slate">Shows here once you write to someone from Sales.</p>
        ) : (
          <>
            {all.replied > 0 ? (
              <p className="mt-2 text-[15px] text-slate">
                {count(outreach.repliedAfter.first, "person", "people")} answered the first message, {outreach.repliedAfter.followUp.toLocaleString("en-US")} answered a follow up.
              </p>
            ) : null}
            <div className="mt-5 grid gap-x-12 gap-y-8 md:grid-cols-2">
              <Rates title="By channel" groups={outreach.channels} />
              <Rates title="By fit" groups={outreach.fits} />
              <Rates title="By message score" groups={outreach.chances} />
              {outreach.kinds.length > 1 ? <Rates title="By kind of person" groups={outreach.kinds} /> : null}
              {outreach.products.length > 1 ? <Rates title="By product" groups={outreach.products} /> : null}
            </div>
            <p className="mt-5 max-w-[70ch] text-[13px] leading-relaxed text-slate">
              A percentage shows once {ENOUGH} people are in a group. Ignita only calls one group better than another when the gap is unlikely to be luck.
            </p>
          </>
        )}
      </section>

      <section aria-labelledby="posts-heading" className="mt-12">
        <h2 id="posts-heading" className="text-[20px] font-semibold tracking-tight">
          Posts that bring visits
        </h2>
        {posts.sent === 0 ? (
          <p className="mt-3 text-[15px] text-slate">Shows here once a post or email from your plan goes out.</p>
        ) : (
          <>
            <Tools rows={posts.tools} />
            {posts.best.length ? (
              <>
                <h3 className="mt-6 text-[15px] font-semibold">Most clicked</h3>
                <ol className="mt-2 divide-y divide-rule border-y border-rule">
                  {posts.best.map((p, i) => (
                    <li key={i} className="flex items-baseline justify-between gap-4 py-2.5 text-[14.5px]">
                      <span className="min-w-0">
                        {p.url ? (
                          <a href={p.url} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-4">
                            {p.title}
                          </a>
                        ) : (
                          <span className="font-medium">{p.title}</span>
                        )}
                        <span className="ml-2 inline-block align-baseline">
                          <ToolChip id={p.tool} />
                        </span>
                      </span>
                      <span className="num shrink-0 text-slate">{count(p.clicks!, "click", "clicks")}</span>
                    </li>
                  ))}
                </ol>
              </>
            ) : null}
            <p className="mt-3 max-w-[70ch] text-[13px] leading-relaxed text-slate">
              Clicks are visits through the tracked link in each post. Likes and views stay on each network, so they are not in here.
            </p>
          </>
        )}
      </section>

      <section aria-labelledby="review-heading" className="mt-12">
        <h2 id="review-heading" className="text-[20px] font-semibold tracking-tight">
          Why some messages get replies
        </h2>
        <p className="mt-2 max-w-[64ch] text-[15px] leading-relaxed text-slate">
          Claude reads the messages people answered next to the ones they did not, and says what to change. Full names and email addresses are left out.
        </p>
        <div className="mt-4">
          <ReviewButton blocked={blocked} again={review !== null} />
        </div>
        {review ? (
          <article className="mt-5 rounded-[10px] border border-rule bg-white px-5 py-5">
            <p className="text-[13px] text-slate">
              {formatDayTime(review.createdAt, workspace.timezone)}, from {count(review.result.read.answered, "answered message", "answered messages")} and{" "}
              {review.result.read.ignored} unanswered
            </p>
            <p className="mt-2 text-[16px] leading-relaxed font-medium">{review.result.summary}</p>
            <div className="mt-4 grid gap-5 md:grid-cols-3">
              <Points title="Change next" items={review.result.changes} />
              <Points title="The answered ones" items={review.result.answered} />
              <Points title="The unanswered ones" items={review.result.ignored} />
            </div>
          </article>
        ) : null}
      </section>
    </div>
  );
}

/** One length to compare by, longest for the best row. No track behind it, because a full one would read as 100%. The number is always written next to it. */
function Bar({ share }: { share: number }) {
  return <span className="block h-2 rounded-r-[4px] bg-night" style={{ width: `${Math.round(share * 100)}%` }} aria-hidden="true" />;
}

function Rates({ title, groups }: { title: string; groups: Group[] }) {
  const top = Math.max(...groups.map((g) => g.rate ?? 0), 1);
  return (
    <div>
      <h3 className="text-[15px] font-semibold">{title}</h3>
      <ul className="mt-2 divide-y divide-rule border-y border-rule">
        {groups.map((g) => (
          <li key={g.id} className="py-2.5">
            <div className="flex items-baseline justify-between gap-4 text-[14.5px]">
              <span className="min-w-0 truncate font-medium">{g.label}</span>
              <span className="shrink-0 text-slate">
                <span className="num">
                  {g.replied} of {g.written}
                </span>{" "}
                <span className={`num ml-2 inline-block min-w-[74px] text-right ${g.rate === null ? "text-[13px]" : "font-semibold text-ink"}`}>{g.rate === null ? "Too few yet" : `${g.rate}%`}</span>
              </span>
            </div>
            {g.rate === null ? null : (
              <div className="mt-1.5">
                <Bar share={g.rate / top} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Tools({ rows }: { rows: ToolRow[] }) {
  const top = Math.max(...rows.map((r) => r.perPost ?? 0), 1);
  return (
    <ul className="mt-4 divide-y divide-rule border-y border-rule">
      {rows.map((r) => (
        <li key={r.tool} className="py-2.5">
          <div className="flex items-baseline justify-between gap-4 text-[14.5px]">
            <ToolChip id={r.tool} className="min-w-0" />
            <span className="shrink-0 text-right text-slate">
              {r.perPost === null ? (
                <span className="num">{r.sent} sent, no link to count</span>
              ) : (
                <>
                  <span className="num">
                    {count(r.clicks, "click", "clicks")} from {count(r.tracked, "post", "posts")}
                  </span>
                  <span className="num ml-3 font-semibold text-ink">{r.perPost.toLocaleString("en-US")} each</span>
                </>
              )}
            </span>
          </div>
          {r.perPost === null ? null : (
            <div className="mt-1.5">
              <Bar share={r.perPost / top} />
              {r.tracked < r.sent ? <p className="mt-1.5 text-[13px] text-slate">{r.sent - r.tracked} more went out without a link to count.</p> : null}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function Points({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <h3 className="text-[14px] font-semibold">{title}</h3>
      <ul className="mt-2 space-y-1.5 text-[14.5px] leading-relaxed text-slate">
        {items.map((it, i) => (
          <li key={i} className="ml-4 list-disc">
            {it}
          </li>
        ))}
      </ul>
    </div>
  );
}
