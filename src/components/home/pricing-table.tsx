import Link from "next/link";
import { FOUNDING, foundingPrice, usd } from "@/lib/billing/founding";
import { limitText, PLAN_IDS, PLANS, toolsText } from "@/lib/billing/plans";

/** The four plans side by side. On a phone they stack. */
export function PricingTable({ start, offer, heading: Heading = "h3" }: { start: string; offer: boolean; heading?: "h2" | "h3" }) {
  return (
    <ul className="grid gap-y-3 md:grid-cols-4 md:gap-0 md:rounded-[14px] md:border md:border-line md:bg-panel">
      {PLAN_IDS.map((id) => {
        const plan = PLANS[id];
        const main = id === "pro";
        const half = offer && id !== "free";
        const rows = [
          `${limitText(plan.launches)} ${plan.launches === 1 ? "launch" : "launches"} at a time`,
          `${limitText(plan.claudeActions)} Claude actions a month`,
          toolsText(plan),
          `${limitText(plan.seats)} ${plan.seats === 1 ? "person" : "people"}`,
        ];
        return (
          <li
            key={id}
            className={`flex flex-col rounded-[14px] border p-6 md:border-0 lg:p-8 ${
              main ? "on-night border-night md:-my-4 md:rounded-[14px] md:py-10 lg:py-12" : "border-line bg-panel md:rounded-none md:bg-transparent"
            } ${id === "starter" ? "md:border-l md:border-line" : ""}`}
          >
            <Heading className="text-[18px] font-bold">{plan.name}</Heading>
            <p className="mt-1 text-[14.5px] md:min-h-[2.9em] leading-[1.45] text-muted">{plan.blurb}</p>
            <p className={`num mt-5 text-[14.5px] text-muted md:h-5 ${half ? "" : "max-md:hidden"}`}>{half ? <s>${plan.monthly} a month</s> : null}</p>
            <p className="num mt-1 font-display text-[clamp(44px,4.3vw,62px)] leading-none tracking-[-0.02em]">
              {half ? usd(foundingPrice(plan.monthly)) : `$${plan.monthly}`}
            </p>
            <p className="num mt-2 text-[14.5px] text-muted">
              {id === "free" ? "No card needed" : `a month, or ${half ? usd(foundingPrice(plan.yearly)) : `$${plan.yearly}`} a year`}
            </p>
            <ul className="num mt-6 mb-7 grid grid-cols-2 gap-x-5 border-t border-line text-[15px] md:mb-8 md:grid-cols-1">
              {rows.map((row) => (
                <li key={row} className="border-b border-line py-2.5">
                  {row}
                </li>
              ))}
            </ul>
            <Link href={start} data-spark={main ? "" : undefined} className={`cta mt-auto w-full ${main ? "" : "cta-quiet bg-transparent"}`}>
              {id === "free" ? "Start free" : `Get ${plan.name}`}
            </Link>
            {half ? <p className="sr-only">With code {FOUNDING.code}</p> : null}
          </li>
        );
      })}
    </ul>
  );
}
