"use client";

import { useState } from "react";
import { formatDay, formatDuration } from "@/lib/time";
import type { ActionPayload, IntegrationId } from "@/lib/types";
import { videoSummary } from "@/lib/video-posting";
import { TikTokPanel, VideoPreview, YouTubePanel } from "./video-settings";

function Count({ length, limit }: { length: number; limit?: number }) {
  if (!limit) return null;
  const over = length > limit;
  return (
    <span className={`num text-[12px] ${over ? "font-semibold text-stop" : "text-slate"}`}>
      {length} of {limit}
    </span>
  );
}

function Clamp({ text, lines = 5 }: { text: string; lines?: number }) {
  const [open, setOpen] = useState(false);
  const long = text.split("\n").length > lines || text.length > 420;
  return (
    <>
      <p className={`text-[15px] leading-relaxed whitespace-pre-wrap ${open || !long ? "" : "line-clamp-5"}`}>{text}</p>
      {long ? (
        <button type="button" className="btn btn-text mt-1 -ml-1 px-1 py-0.5 text-[13px]" onClick={() => setOpen(!open)}>
          {open ? "Show less" : "Show all"}
        </button>
      ) : null}
    </>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <p className="text-[13px] text-slate">{children}</p>;
}

export function PayloadView({ payload, limit, tool }: { payload: ActionPayload; limit?: number; tool?: IntegrationId }) {
  switch (payload.kind) {
    case "post":
    case "message":
      return (
        <div>
          <Clamp text={payload.text} />
          <div className="mt-1">
            <Count length={payload.text.length} limit={limit} />
          </div>
        </div>
      );
    case "email":
      return (
        <div className="rounded-md border border-rule bg-white px-4 py-3">
          <Label>{payload.to ? `To ${payload.toName || payload.to} (${payload.to})` : "No recipient yet. This will be saved as a draft."}</Label>
          <p className="mt-1 text-[15px] font-semibold">{payload.subject}</p>
          <div className="mt-2">
            <Clamp text={payload.body} />
          </div>
        </div>
      );
    case "event":
      return (
        <div>
          <p className="text-[15px] font-semibold">{payload.title}</p>
          <p className="num mt-1 text-[14px] text-slate">
            {formatDay(payload.date)} at {payload.time} for {formatDuration(payload.durationMinutes)}
          </p>
          <p className="mt-1 text-[14px] text-slate">{payload.attendees.length ? `Invites ${payload.attendees.join(", ")}` : "Internal, no invites"}</p>
          {payload.description ? (
            <div className="mt-2">
              <Clamp text={payload.description} />
            </div>
          ) : null}
        </div>
      );
    case "clip":
      return (
        <div className="space-y-2">
          <p className="text-[15px] leading-snug font-semibold">{payload.hook}</p>
          <ol className="list-decimal space-y-0.5 pl-5 text-[14px] text-ink/85">
            {payload.shots.map((shot, i) => (
              <li key={i}>{shot}</li>
            ))}
          </ol>
          <p className="text-[14px] leading-relaxed text-slate">
            Caption: <span className="text-ink">{payload.caption}</span>
          </p>
          <p className="num text-[13px] text-slate">About {payload.lengthSeconds} seconds</p>
          {payload.videoUrl ? (
            <>
              <VideoPreview url={payload.videoUrl} />
              {tool && videoSummary(tool, payload) ? <p className="text-[13px] text-slate">{videoSummary(tool, payload)}</p> : null}
            </>
          ) : null}
        </div>
      );
    case "listing":
      return (
        <div className="space-y-2 rounded-md border border-rule bg-white px-4 py-3">
          <p className="text-[15px] font-semibold">{payload.title}</p>
          {payload.tagline ? <p className="text-[15px] text-ink/85">{payload.tagline}</p> : null}
          {payload.subreddit ? <Label>For r/{payload.subreddit}. Read its rules before you post.</Label> : null}
          <Clamp text={payload.body} />
          {payload.firstComment ? (
            <div className="border-t border-rule pt-2">
              <Label>First comment</Label>
              <Clamp text={payload.firstComment} lines={3} />
            </div>
          ) : null}
        </div>
      );
    case "article":
      return (
        <div className="rounded-md border border-rule bg-white px-4 py-3">
          <p className="text-[17px] font-semibold">{payload.title}</p>
          {payload.tags.length ? <Label>Tags: {payload.tags.join(", ")}</Label> : null}
          <div className="mt-2">
            <Clamp text={payload.body} />
          </div>
        </div>
      );
    case "newsletter":
      return (
        <div className="rounded-md border border-rule bg-white px-4 py-3">
          <p className="text-[15px] font-semibold">{payload.subject}</p>
          <Label>{payload.previewText}</Label>
          <div className="mt-2">
            <Clamp text={payload.body} />
          </div>
        </div>
      );
  }
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[13px] text-slate">
        {label}
      </label>
      {children}
    </div>
  );
}

export function PayloadEditor({
  value,
  onChange,
  limit,
  idPrefix,
  tool,
}: {
  value: ActionPayload;
  onChange: (next: ActionPayload) => void;
  limit?: number;
  idPrefix: string;
  tool?: IntegrationId;
}) {
  const id = (name: string) => `${idPrefix}-${name}`;
  const text = (name: string, v: string, set: (s: string) => void, rows = 0) =>
    rows ? (
      <textarea id={id(name)} className="field" style={{ minHeight: `${rows * 1.5}rem` }} value={v} onChange={(e) => set(e.target.value)} />
    ) : (
      <input id={id(name)} className="field" value={v} onChange={(e) => set(e.target.value)} />
    );

  switch (value.kind) {
    case "post":
    case "message":
      return (
        <div>
          <Field id={id("text")} label="Text">
            {text("text", value.text, (s) => onChange({ ...value, text: s }), 7)}
          </Field>
          <Count length={value.text.length} limit={limit} />
        </div>
      );
    case "email":
      return (
        <div className="space-y-3">
          <Label>{value.to ? `To ${value.toName || value.to} (${value.to})` : "No recipient. Saves as a draft."}</Label>
          <Field id={id("subject")} label="Subject">
            {text("subject", value.subject, (s) => onChange({ ...value, subject: s }))}
          </Field>
          <Field id={id("body")} label="Email">
            {text("body", value.body, (s) => onChange({ ...value, body: s }), 10)}
          </Field>
        </div>
      );
    case "event":
      return (
        <div className="space-y-3">
          <Field id={id("title")} label="Title">
            {text("title", value.title, (s) => onChange({ ...value, title: s }))}
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field id={id("date")} label="Date">
              <input id={id("date")} type="date" className="field" value={value.date} onChange={(e) => onChange({ ...value, date: e.target.value })} />
            </Field>
            <Field id={id("time")} label="Time">
              <input id={id("time")} type="time" className="field" value={value.time} onChange={(e) => onChange({ ...value, time: e.target.value })} />
            </Field>
            <Field id={id("duration")} label="Minutes">
              <input
                id={id("duration")}
                type="number"
                min={15}
                max={480}
                step={15}
                className="field"
                value={value.durationMinutes}
                onChange={(e) => onChange({ ...value, durationMinutes: Number(e.target.value) })}
              />
            </Field>
          </div>
          <Field id={id("description")} label="Description">
            {text("description", value.description, (s) => onChange({ ...value, description: s }), 4)}
          </Field>
        </div>
      );
    case "clip":
      return (
        <div className="space-y-3">
          <Field id={id("hook")} label="Hook">
            {text("hook", value.hook, (s) => onChange({ ...value, hook: s }))}
          </Field>
          <Field id={id("shots")} label="Shots, one per line">
            {text("shots", value.shots.join("\n"), (s) => onChange({ ...value, shots: s.split("\n") }), 5)}
          </Field>
          <Field id={id("caption")} label="Caption">
            {text("caption", value.caption, (s) => onChange({ ...value, caption: s }), 3)}
          </Field>
          <Count length={value.caption.length} limit={limit} />
          <Field id={id("video")} label="Video link (optional)">
            <input
              id={id("video")}
              className="field"
              type="url"
              inputMode="url"
              placeholder="https://.../clip.mp4"
              value={value.videoUrl ?? ""}
              onChange={(e) => onChange({ ...value, videoUrl: e.target.value })}
            />
          </Field>
          <p className="text-[12px] leading-snug text-slate">
            A direct link to the finished MP4 or MOV. With it, Claude posts the clip for you once you sign in to TikTok, YouTube or Instagram in Tools, or connect Buffer or Postiz (MP4 only).
          </p>
          {value.videoUrl && tool === "tiktok" ? <TikTokPanel value={value} onChange={onChange} id={id} /> : null}
          {value.videoUrl && tool === "youtube" ? <YouTubePanel value={value} onChange={onChange} id={id} /> : null}
          {value.videoUrl && tool === "instagram" ? <VideoPreview url={value.videoUrl} /> : null}
        </div>
      );
    case "listing":
      return (
        <div className="space-y-3">
          <Field id={id("title")} label="Title">
            {text("title", value.title, (s) => onChange({ ...value, title: s }))}
          </Field>
          {tool === "reddit" ? (
            <Field id={id("subreddit")} label="Subreddit, without r/">
              {text("subreddit", value.subreddit ?? "", (s) => onChange({ ...value, subreddit: s.trim().replace(/^\/?r\//i, "") || undefined }))}
            </Field>
          ) : (
            <Field id={id("tagline")} label="Tagline">
              {text("tagline", value.tagline, (s) => onChange({ ...value, tagline: s }))}
            </Field>
          )}
          <Field id={id("body")} label="Description or post">
            {text("body", value.body, (s) => onChange({ ...value, body: s }), 6)}
          </Field>
          <Field id={id("comment")} label="First comment">
            {text("comment", value.firstComment, (s) => onChange({ ...value, firstComment: s }), 4)}
          </Field>
        </div>
      );
    case "article":
      return (
        <div className="space-y-3">
          <Field id={id("title")} label="Title">
            {text("title", value.title, (s) => onChange({ ...value, title: s }))}
          </Field>
          <Field id={id("body")} label="Article, in Markdown">
            {text("body", value.body, (s) => onChange({ ...value, body: s }), 14)}
          </Field>
          <Field id={id("tags")} label="Tags, comma separated">
            {text("tags", value.tags.join(", "), (s) => onChange({ ...value, tags: s.split(",").map((t) => t.trim()).filter(Boolean).slice(0, 4) }))}
          </Field>
        </div>
      );
    case "newsletter":
      return (
        <div className="space-y-3">
          <Field id={id("subject")} label="Subject">
            {text("subject", value.subject, (s) => onChange({ ...value, subject: s }))}
          </Field>
          <Field id={id("preview")} label="Preview text">
            {text("preview", value.previewText, (s) => onChange({ ...value, previewText: s }))}
          </Field>
          <Field id={id("body")} label="Newsletter">
            {text("body", value.body, (s) => onChange({ ...value, body: s }), 10)}
          </Field>
        </div>
      );
  }
}
