"use client";

import { useState } from "react";
import type { IntegrationId } from "@/lib/types";
import { pulse } from "../coil";
import { ToolChip } from "../tool-chip";
import picture from "./made/linkedin.svg";

type Item = {
  tool: IntegrationId;
  title: string;
  when: string;
  text: string;
  picture?: { src: string; width: number; height: number };
  /** What happens once it is approved. Not every tool lets an app post for you. */
  then: string;
};

const ITEMS: Item[] = [
  {
    tool: "linkedin",
    title: "Post with its picture",
    when: "Thu 9:00 AM",
    text: "Your revenue moved last month. Can you say why before the board asks? Ledgerline reads your billing and writes the reason in one plain sentence. Try it free at ledgerline.app",
    picture,
    then: "Goes out Thu 9:00 AM.",
  },
  {
    tool: "reddit",
    title: "Post for r/SaaS",
    when: "Thu 6:00 PM",
    text: "When revenue swings, check expansion and churn separately first. Here is the order we look at it in.",
    then: "Opens in Reddit on Thu 6:00 PM, filled in. You press post.",
  },
  {
    tool: "gmail",
    title: "Follow up to Mia Chen",
    when: "Mon 10:00 AM",
    text: "Hi Mia, did December close any faster? If you send me the month that confused you most, I will run it and show you what Ledgerline says.",
    then: "Goes out Mon 10:00 AM, unless Mia replies first.",
  },
];

type Choice = "approved" | "denied";

/** The queue, as it works in the app. Nothing here is sent. */
export function QueueDemo() {
  const [chosen, setChosen] = useState<Record<number, Choice>>({});
  const left = ITEMS.length - Object.keys(chosen).length;

  const choose = (i: number, choice: Choice) => {
    setChosen((now) => ({ ...now, [i]: choice }));
    if (choice === "approved") pulse();
  };

  return (
    <div className="self-start overflow-hidden rounded-[14px] border border-line bg-panel text-ink">
      <p className="flex min-h-14 items-center justify-between gap-4 border-b border-rule px-5 text-[14px] text-slate">
        <b className="text-[17px] font-bold text-ink">Queue</b>
        {left ? (
          <span role="status">
            {left} {left === 1 ? "draft waits" : "drafts wait"} for your OK
          </span>
        ) : (
          <button type="button" onClick={() => setChosen({})} className="link min-h-11 font-medium text-ink">
            Start again
          </button>
        )}
      </p>
      <ul>
        {ITEMS.map((item, i) => {
          const choice = chosen[i];
          return (
            <li key={item.title} className="border-b border-rule px-5 py-4 last:border-b-0">
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <ToolChip id={item.tool} />
                <span className="text-[15px] font-semibold">{item.title}</span>
                <span className="num ml-auto text-[13px] text-slate">{item.when}</span>
              </p>
              <div className="mt-2 flex flex-col items-start gap-3 sm:flex-row sm:gap-4">
                {item.picture ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.picture.src} width={item.picture.width} height={item.picture.height} alt="" className="mt-1 h-auto w-[220px] flex-none sm:w-[148px]" />
                ) : null}
                <p className={`text-[15px] leading-[1.5] transition-colors duration-[280ms] ${choice ? "text-slate" : ""}`}>{item.text}</p>
              </div>
              {choice ? (
                <p key={choice} role="status" className={`rise mt-3 flex min-h-10 items-center gap-2.5 text-[14.5px] font-semibold ${choice === "approved" ? "text-go" : "text-stop"}`}>
                  {choice === "approved" ? <SunMark /> : null}
                  {choice === "approved" ? item.then : "Denied. It will not go out."}
                </p>
              ) : (
                <p className="mt-3 flex gap-2">
                  <button type="button" onClick={() => choose(i, "approved")} className="tap h-10 min-w-28 rounded-[6px] bg-go px-4 text-[14.5px] font-semibold text-white hover:bg-[#25583f]">
                    Approve
                  </button>
                  <button type="button" onClick={() => choose(i, "denied")} className="tap h-10 min-w-24 rounded-[6px] border border-stop/40 px-4 text-[14.5px] font-semibold text-stop hover:bg-stop/5">
                    Deny
                  </button>
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The sun of the logo coming up over its line: approved. */
function SunMark() {
  return (
    <svg aria-hidden="true" width="26" height="18" viewBox="0 0 26 18" className="flex-none">
      <svg width="26" height="15">
        <circle cx="13" cy="15" r="8" fill="var(--color-dawn)" className="sun-up" />
      </svg>
      <path d="M1.5 15h23" stroke="var(--color-night)" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}
