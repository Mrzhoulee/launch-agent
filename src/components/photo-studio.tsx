"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Post images: one photo in, a sized and branded image out for every channel.
 * Editing happens in the browser. Send to Claude uploads three post sizes so
 * Claude puts the image on a launch's posts and publishes it with them.
 */

/** The sizes sent to Claude. They match the server's media sizes. */
const SEND_SIZES = [
  { field: "social", width: 1600, height: 900 },
  { field: "linkedin", width: 1200, height: 627 },
  { field: "instagram", width: 1080, height: 1350 },
] as const;

export type LaunchOption = { id: string; name: string };

const PRESETS = [
  { id: "social", label: "X, Bluesky and Threads", width: 1600, height: 900 },
  { id: "linkedin", label: "LinkedIn", width: 1200, height: 627 },
  { id: "instagram", label: "Instagram post", width: 1080, height: 1350 },
  { id: "square", label: "Square", width: 1080, height: 1080 },
  { id: "story", label: "Story or reel cover", width: 1080, height: 1920 },
  { id: "producthunt", label: "Product Hunt gallery", width: 1270, height: 760 },
  { id: "email", label: "Email header", width: 1200, height: 600 },
  { id: "article", label: "Article cover", width: 1000, height: 420 },
] as const;

type Preset = (typeof PRESETS)[number];

type Look = {
  zoom: number;
  focusX: number;
  focusY: number;
  brightness: number;
  contrast: number;
  saturation: number;
  headline: string;
  subline: string;
  position: "top" | "center" | "bottom";
  band: "none" | "dark" | "light" | "brand";
  brand: string;
};

const START: Look = {
  zoom: 1,
  focusX: 0.5,
  focusY: 0.5,
  brightness: 100,
  contrast: 100,
  saturation: 100,
  headline: "",
  subline: "",
  position: "bottom",
  band: "dark",
  brand: "#1c2440",
};

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > maxWidth && line) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
  }
  return lines;
}

function render(canvas: HTMLCanvasElement, img: HTMLImageElement, preset: { width: number; height: number }, look: Look) {
  const { width: W, height: H } = preset;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, W, H);

  // Cover the frame, then zoom and pan around the focus point.
  const scale = Math.max(W / img.naturalWidth, H / img.naturalHeight) * look.zoom;
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  const dx = Math.min(0, Math.max(W - dw, W / 2 - look.focusX * dw));
  const dy = Math.min(0, Math.max(H - dh, H / 2 - look.focusY * dh));
  ctx.filter = `brightness(${look.brightness}%) contrast(${look.contrast}%) saturate(${look.saturation}%)`;
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.filter = "none";

  if (!look.headline && !look.subline) return;
  const pad = Math.round(Math.min(W, H) * 0.07);
  const headSize = Math.round(Math.min(W, H) * (H > W ? 0.075 : 0.09));
  const subSize = Math.round(headSize * 0.45);
  const font = "'Schibsted Grotesk Variable', system-ui, sans-serif";

  ctx.font = `700 ${headSize}px ${font}`;
  const headLines = look.headline ? wrap(ctx, look.headline, W - pad * 2) : [];
  ctx.font = `500 ${subSize}px ${font}`;
  const subLines = look.subline ? wrap(ctx, look.subline, W - pad * 2) : [];
  const blockH = headLines.length * headSize * 1.08 + (subLines.length ? subSize * 0.6 + subLines.length * subSize * 1.3 : 0);

  const top = look.position === "top" ? pad : look.position === "center" ? (H - blockH) / 2 : H - pad - blockH;

  if (look.band !== "none") {
    ctx.fillStyle = look.band === "dark" ? "rgba(20,27,36,0.72)" : look.band === "light" ? "rgba(250,250,248,0.86)" : look.brand;
    const bandTop = look.position === "top" ? 0 : look.position === "center" ? top - pad * 0.6 : top - pad * 0.6;
    const bandH = look.position === "center" ? blockH + pad * 1.2 : look.position === "top" ? top + blockH + pad * 0.6 : H - bandTop;
    ctx.fillRect(0, bandTop, W, bandH);
  }

  const ink = look.band === "light" ? "#141b24" : "#ffffff";
  let y = top;
  ctx.textBaseline = "top";
  ctx.fillStyle = ink;
  ctx.font = `700 ${headSize}px ${font}`;
  for (const l of headLines) {
    ctx.fillText(l, pad, y);
    y += headSize * 1.08;
  }
  if (subLines.length) {
    y += subSize * 0.6;
    ctx.font = `500 ${subSize}px ${font}`;
    ctx.globalAlpha = 0.85;
    for (const l of subLines) {
      ctx.fillText(l, pad, y);
      y += subSize * 1.3;
    }
    ctx.globalAlpha = 1;
  }
}

function download(canvas: HTMLCanvasElement, name: string): Promise<void> {
  return new Promise((resolve) =>
    canvas.toBlob((blob) => {
      if (blob) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
      }
      resolve();
    }, "image/png"),
  );
}

function jpegBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
}

export function PhotoStudio({ launches }: { launches: LaunchOption[] }) {
  const router = useRouter();
  const [launchId, setLaunchId] = useState(launches[0]?.id ?? "");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ text: string; error?: boolean } | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [preset, setPreset] = useState<Preset>(PRESETS[0]);
  const [look, setLook] = useState<Look>(START);
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; fx: number; fy: number } | null>(null);

  const draw = useCallback(() => {
    if (canvas.current && img) render(canvas.current, img, preset, look);
  }, [img, preset, look]);

  useEffect(() => {
    draw();
    // Redraw once the brand font finishes loading so text measures correctly.
    document.fonts?.ready.then(draw).catch(() => undefined);
  }, [draw]);

  const load = (file: File) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      setImg(image);
      setLook((l) => ({ ...l, zoom: 1, focusX: 0.5, focusY: 0.5 }));
    };
    image.src = url;
  };

  const set = <K extends keyof Look>(key: K, value: Look[K]) => setLook((l) => ({ ...l, [key]: value }));

  const sendToClaude = async () => {
    if (!img || !launchId) return;
    setSending(true);
    setSent(null);
    try {
      const form = new FormData();
      form.append("launchId", launchId);
      const off = document.createElement("canvas");
      for (const size of SEND_SIZES) {
        render(off, img, size, look);
        const blob = await jpegBlob(off);
        if (!blob) throw new Error("This browser could not prepare the image.");
        form.append(size.field, blob, `${size.field}.jpg`);
      }
      const res = await fetch("/api/media", { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as { error?: string; attached?: number; launchName?: string };
      if (!res.ok || data.error) {
        setSent({ text: data.error ?? "Sending failed. Try again.", error: true });
      } else {
        const name = data.launchName ?? "your launch";
        setSent({
          text: data.attached
            ? `Sent. Claude added it to ${data.attached} ${data.attached === 1 ? "post" : "posts"} for ${name}, and uses it on new posts too.`
            : `Sent. Claude puts it on ${name}'s posts as it writes them.`,
        });
        router.refresh();
      }
    } catch (err) {
      setSent({ text: err instanceof Error ? err.message : "Sending failed. Try again.", error: true });
    } finally {
      setSending(false);
    }
  };

  const exportAll = async () => {
    if (!img) return;
    setBusy(true);
    const off = document.createElement("canvas");
    for (const p of PRESETS) {
      render(off, img, p, look);
      await download(off, `launch-${p.id}-${p.width}x${p.height}.png`);
      await new Promise((r) => setTimeout(r, 250));
    }
    setBusy(false);
  };

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div>
        {img ? (
          <div className="rounded-[10px] border border-rule bg-white p-3">
            <canvas
              ref={canvas}
              className="mx-auto block h-auto max-h-[70dvh] w-auto max-w-full cursor-grab touch-none active:cursor-grabbing"
              aria-label={`Preview at ${preset.width} by ${preset.height}. Drag to move the photo.`}
              onPointerDown={(e) => {
                (e.target as HTMLElement).setPointerCapture(e.pointerId);
                drag.current = { x: e.clientX, y: e.clientY, fx: look.focusX, fy: look.focusY };
              }}
              onPointerMove={(e) => {
                const d = drag.current;
                const rect = canvas.current?.getBoundingClientRect();
                if (!d || !rect) return;
                const fx = Math.min(1, Math.max(0, d.fx - (e.clientX - d.x) / rect.width / look.zoom));
                const fy = Math.min(1, Math.max(0, d.fy - (e.clientY - d.y) / rect.height / look.zoom));
                setLook((l) => ({ ...l, focusX: fx, focusY: fy }));
              }}
              onPointerUp={() => (drag.current = null)}
            />
            <p className="mt-2 text-center text-[13px] text-slate">
              {preset.label}, {preset.width} by {preset.height}. Drag the photo to frame it.
            </p>
          </div>
        ) : (
          <label className="flex min-h-80 cursor-pointer flex-col items-center justify-center gap-2 rounded-[10px] border border-dashed border-slate bg-white px-6 text-center">
            <span className="text-[17px] font-semibold">Choose a photo</span>
            <span className="max-w-[40ch] text-[14px] text-slate">A product shot, a screenshot or a team photo. It stays on your computer.</span>
            <input type="file" accept="image/*" className="sr-only" onChange={(e) => e.target.files?.[0] && load(e.target.files[0])} />
          </label>
        )}
      </div>

      <div className="space-y-6">
        <fieldset>
          <legend className="text-[15px] font-semibold">Size</legend>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPreset(p)}
                className={`rounded-md border px-2 py-1.5 text-left text-[13px] leading-snug ${preset.id === p.id ? "border-ink bg-ink text-white" : "border-rule bg-white hover:border-slate"}`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-[15px] font-semibold">Adjust</legend>
          <Slider label="Zoom" min={1} max={3} step={0.05} value={look.zoom} onChange={(v) => set("zoom", v)} />
          <Slider label="Brightness" min={50} max={150} value={look.brightness} onChange={(v) => set("brightness", v)} />
          <Slider label="Contrast" min={50} max={150} value={look.contrast} onChange={(v) => set("contrast", v)} />
          <Slider label="Color" min={0} max={200} value={look.saturation} onChange={(v) => set("saturation", v)} />
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-[15px] font-semibold">Text</legend>
          <input className="field" placeholder="Headline, like Launching today" value={look.headline} onChange={(e) => set("headline", e.target.value)} aria-label="Headline" />
          <input className="field" placeholder="Second line, optional" value={look.subline} onChange={(e) => set("subline", e.target.value)} aria-label="Second line" />
          <div className="grid grid-cols-2 gap-2">
            <select className="field" value={look.position} onChange={(e) => set("position", e.target.value as Look["position"])} aria-label="Text position">
              <option value="top">Top</option>
              <option value="center">Middle</option>
              <option value="bottom">Bottom</option>
            </select>
            <select className="field" value={look.band} onChange={(e) => set("band", e.target.value as Look["band"])} aria-label="Background behind text">
              <option value="dark">Dark band</option>
              <option value="light">Light band</option>
              <option value="brand">Brand color</option>
              <option value="none">No band</option>
            </select>
          </div>
          {look.band === "brand" ? (
            <label className="flex items-center gap-2 text-[13px] text-slate">
              Brand color
              <input type="color" value={look.brand} onChange={(e) => set("brand", e.target.value)} className="h-8 w-12 cursor-pointer rounded border border-rule" />
            </label>
          ) : null}
        </fieldset>

        <section aria-labelledby="send-heading" className="rounded-[10px] border border-ink bg-white px-4 py-4">
          <h2 id="send-heading" className="text-[15px] font-semibold">
            Send to Claude
          </h2>
          <p className="mt-1 text-[13px] leading-relaxed text-slate">
            Claude puts this image on the launch&apos;s posts, sized for each channel, and posts it with them.
          </p>
          {launches.length ? (
            <div className="mt-3 flex flex-col gap-2">
              <label htmlFor="send-launch" className="sr-only">
                Launch
              </label>
              <select id="send-launch" className="field" value={launchId} onChange={(e) => setLaunchId(e.target.value)}>
                {launches.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
              <button type="button" className="btn btn-ink" disabled={!img || sending || !launchId} onClick={sendToClaude}>
                {sending ? "Sending to Claude" : img ? "Send to Claude" : "Choose a photo first"}
              </button>
            </div>
          ) : (
            <p className="mt-2 text-[13px]">
              <Link href="/app/launches/new" className="font-medium underline underline-offset-4">
                Create a launch
              </Link>{" "}
              first, then send images to it.
            </p>
          )}
          {sent ? (
            <p role="status" className={`mt-2 text-[13px] leading-relaxed ${sent.error ? "text-stop" : "text-go"}`}>
              {sent.text}
            </p>
          ) : null}
        </section>

        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-quiet" disabled={!img} onClick={() => canvas.current && download(canvas.current, `launch-${preset.id}-${preset.width}x${preset.height}.png`)}>
            Download this size
          </button>
          <button type="button" className="btn btn-quiet" disabled={!img || busy} onClick={exportAll}>
            {busy ? "Exporting" : "Download every size"}
          </button>
          {img ? (
            <label className="btn btn-text cursor-pointer">
              New photo
              <input type="file" accept="image/*" className="sr-only" onChange={(e) => e.target.files?.[0] && load(e.target.files[0])} />
            </label>
          ) : null}
          <button type="button" className="btn btn-text" onClick={() => setLook({ ...START })}>
            Reset
          </button>
        </div>
      </div>
    </div>
  );
}

function Slider({ label, min, max, step = 1, value, onChange }: { label: string; min: number; max: number; step?: number; value: number; onChange: (v: number) => void }) {
  return (
    <label className="grid grid-cols-[90px_minmax(0,1fr)] items-center gap-3 text-[13px] text-slate">
      {label}
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="accent-[var(--color-ink)]" />
    </label>
  );
}
