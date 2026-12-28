"use client";

import { useEffect, useState } from "react";
import { tiktokAccountAction, type TikTokAccount } from "@/app/actions/social";
import { TIKTOK_PRIVACY, YOUTUBE_PRIVACY, type ClipPayload, type IntegrationId, type TikTokPrivacy, type TikTokSettings, type YouTubePrivacy } from "@/lib/types";
import { videoUrlAllowed } from "@/lib/video-link";
import { TIKTOK_PRIVACY_LABEL, videoConsent, YOUTUBE_TITLE_MAX, youtubeTitle } from "@/lib/video-posting";
import type { ActionPayload } from "@/lib/types";

/** The finished video, so people see what they are about to post. */
export function VideoPreview({ url, maxSeconds }: { url: string; maxSeconds?: number | null }) {
  const [seen, setSeen] = useState<{ url: string; seconds?: number; broken?: boolean }>({ url });
  if (!videoUrlAllowed(url)) return null;
  const now = seen.url === url ? seen : { url };
  const tooLong = maxSeconds && now.seconds && now.seconds > maxSeconds;
  return (
    <div>
      <video
        key={url}
        src={url}
        controls
        playsInline
        preload="metadata"
        className="max-h-80 max-w-full rounded-md border border-rule bg-ink"
        onLoadedMetadata={(e) => setSeen({ url, seconds: e.currentTarget.duration })}
        onError={() => setSeen({ url, broken: true })}
      />
      {now.broken ? (
        <p className="mt-1 text-[13px] text-[#8a5a12]">This link did not play as a video. Use a link that opens the MP4 or MOV file itself.</p>
      ) : null}
      {tooLong ? (
        <p className="mt-1 text-[13px] text-stop">
          This video is {Math.ceil(now.seconds!)} seconds long. This TikTok account can post up to {maxSeconds} seconds.
        </p>
      ) : null}
    </div>
  );
}

const box = "size-4 accent-[var(--color-ink)]";

/** Everything TikTok asks people to choose for each video. Nothing is chosen for them. */
export function TikTokPanel({ value, onChange, id }: { value: ClipPayload; onChange: (next: ClipPayload) => void; id: (name: string) => string }) {
  const [account, setAccount] = useState<TikTokAccount | null>(null);
  useEffect(() => {
    let on = true;
    tiktokAccountAction()
      .then((a) => on && setAccount(a))
      .catch(() => on && setAccount({ state: "error", error: "TikTok could not be reached. Close Edit and try again." }));
    return () => {
      on = false;
    };
  }, []);

  const t = value.tiktok ?? {};
  const set = (patch: Partial<TikTokSettings>) => onChange({ ...value, tiktok: { ...t, ...patch } });
  const live = account?.state === "signed_in" ? account : null;
  const options = live ? live.privacyOptions : TIKTOK_PRIVACY;
  const branded = Boolean(t.promotes && t.brandedContent);
  const blocked = (p: TikTokPrivacy) => (branded && p === "SELF_ONLY") || Boolean(live && !live.audited && p !== "SELF_ONLY");
  const allow = [
    { key: "comment" as const, label: "Comment", off: live?.commentOff },
    { key: "duet" as const, label: "Duet", off: live?.duetOff },
    { key: "stitch" as const, label: "Stitch", off: live?.stitchOff },
  ];

  return (
    <fieldset className="space-y-4 rounded-md border border-rule bg-paper px-4 py-4">
      <legend className="px-1 text-[14px] font-semibold">Post on TikTok</legend>
      <p className="text-[14px]" role="status">
        {!account
          ? "Reading your TikTok account"
          : account.state === "signed_in"
            ? <>Posting as <span className="font-semibold">{account.nickname || account.username}</span></>
            : account.state === "publisher"
              ? `Posting through your ${account.name} account.${account.everyoneOnly ? ` ${account.name} can only post for everyone to see. With any other choice it waits there as a draft.` : ""}`
              : account.state === "none"
                ? "TikTok is not connected yet. Sign in to TikTok or connect Buffer or Postiz in Tools to have it posted for you."
                : account.error}
      </p>
      <VideoPreview url={value.videoUrl ?? ""} maxSeconds={live?.maxSeconds} />

      <div>
        <label htmlFor={id("tt-privacy")} className="mb-1 block text-[13px] text-slate">
          Who can see this video
        </label>
        <select id={id("tt-privacy")} className="field" value={t.privacy ?? ""} onChange={(e) => set({ privacy: (e.target.value || undefined) as TikTokPrivacy | undefined })}>
          <option value="">Choose</option>
          {options.map((p) => (
            <option key={p} value={p} disabled={blocked(p)}>
              {TIKTOK_PRIVACY_LABEL[p]}
            </option>
          ))}
        </select>
        {branded ? <p className="mt-1 text-[12px] text-slate">Branded content visibility cannot be set to private.</p> : null}
        {live && !live.audited ? <p className="mt-1 text-[12px] text-slate">Until TikTok finishes reviewing Ignita, it only takes videos set to Only me, from private accounts. You can change who sees it in the TikTok app after.</p> : null}
      </div>

      <div>
        <p className="mb-1 text-[13px] text-slate">Allow users to</p>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {allow.map((a) => (
            <label key={a.key} className={`flex items-center gap-2 text-[14px] ${a.off ? "text-slate/60" : ""}`} title={a.off ? "Turned off in your TikTok settings" : undefined}>
              <input type="checkbox" className={box} disabled={a.off} checked={!a.off && Boolean(t[a.key])} onChange={(e) => set({ [a.key]: e.target.checked })} />
              {a.label}
            </label>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <label className="flex items-start gap-2 text-[14px]">
          <input
            type="checkbox"
            className={`${box} mt-0.5`}
            checked={Boolean(t.promotes)}
            onChange={(e) => set(e.target.checked ? { promotes: true } : { promotes: false, yourBrand: false, brandedContent: false })}
          />
          <span>
            Disclose video content
            <span className="block text-[12px] text-slate">Turn on if this video promotes goods or services in exchange for something of value. It can promote yourself, a third party, or both.</span>
          </span>
        </label>
        {t.promotes ? (
          <div className="space-y-2 pl-6">
            <label className="flex items-start gap-2 text-[14px]">
              <input type="checkbox" className={`${box} mt-0.5`} checked={Boolean(t.yourBrand)} onChange={(e) => set({ yourBrand: e.target.checked })} />
              <span>
                Your brand
                <span className="block text-[12px] text-slate">You are promoting yourself or your own business.</span>
              </span>
            </label>
            <label className={`flex items-start gap-2 text-[14px] ${t.privacy === "SELF_ONLY" ? "text-slate/60" : ""}`}>
              <input
                type="checkbox"
                className={`${box} mt-0.5`}
                disabled={t.privacy === "SELF_ONLY" && !t.brandedContent}
                checked={Boolean(t.brandedContent)}
                onChange={(e) => set({ brandedContent: e.target.checked })}
              />
              <span>
                Branded content
                <span className="block text-[12px] text-slate">You are promoting another brand or a third party. {t.privacy === "SELF_ONLY" ? "Branded content visibility cannot be set to private." : ""}</span>
              </span>
            </label>
            {t.yourBrand || t.brandedContent ? (
              <p className="text-[13px]">Your photo/video will be labeled as &lsquo;{t.brandedContent ? "Paid partnership" : "Promotional content"}&rsquo;.</p>
            ) : null}
          </div>
        ) : null}
      </div>
    </fieldset>
  );
}

const YT_LABEL: Record<YouTubePrivacy, string> = { public: "Public", unlisted: "Unlisted", private: "Private" };

export function YouTubePanel({ value, onChange, id }: { value: ClipPayload; onChange: (next: ClipPayload) => void; id: (name: string) => string }) {
  const y = value.youtube ?? {};
  const set = (patch: Partial<NonNullable<ClipPayload["youtube"]>>) => onChange({ ...value, youtube: { ...y, ...patch } });
  const length = youtubeTitle(value).length;
  return (
    <fieldset className="space-y-4 rounded-md border border-rule bg-paper px-4 py-4">
      <legend className="px-1 text-[14px] font-semibold">Upload to YouTube</legend>
      <VideoPreview url={value.videoUrl ?? ""} />
      <div>
        <label htmlFor={id("yt-title")} className="mb-1 block text-[13px] text-slate">
          Title
        </label>
        <input id={id("yt-title")} className="field" value={y.title ?? ""} placeholder={value.hook} onChange={(e) => set({ title: e.target.value })} />
        <p className={`num mt-1 text-[12px] ${length > YOUTUBE_TITLE_MAX ? "font-semibold text-stop" : "text-slate"}`}>
          {length} of {YOUTUBE_TITLE_MAX}. {y.title?.trim() ? "" : "The hook is used when this is empty. "}The caption is the description.
        </p>
      </div>
      <div>
        <label htmlFor={id("yt-privacy")} className="mb-1 block text-[13px] text-slate">
          Who can see this video
        </label>
        <select id={id("yt-privacy")} className="field" value={y.privacy ?? "public"} onChange={(e) => set({ privacy: e.target.value as YouTubePrivacy })}>
          {YOUTUBE_PRIVACY.map((p) => (
            <option key={p} value={p}>
              {YT_LABEL[p]}
            </option>
          ))}
        </select>
      </div>
      <label className="flex items-center gap-2 text-[14px]">
        <input type="checkbox" className={box} checked={Boolean(y.madeForKids)} onChange={(e) => set({ madeForKids: e.target.checked })} />
        This video is made for kids
      </label>
    </fieldset>
  );
}

/** What the person agrees to by approving. Sits right above the button. */
export function ConsentLine({ tool, payload }: { tool: IntegrationId; payload: ActionPayload }) {
  const consent = videoConsent(tool, payload);
  if (!consent) return null;
  return (
    <p className="mt-4 text-[13px] leading-relaxed text-slate">
      {consent.before}{" "}
      {consent.links.map((l, i) => (
        <span key={l.href}>
          {i ? " and " : ""}
          <a href={l.href} target="_blank" rel="noopener noreferrer" className="font-medium text-ink underline underline-offset-4">
            {l.text}
          </a>
        </span>
      ))}
      . {consent.note}
    </p>
  );
}
