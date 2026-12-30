# Homepage redesign

## Why
The homepage looked like every other AI site: near black with a violet glow, glass cards, a serif headline with one word in amber italics, and a small capitals label over every section. Otto asked for a design that does not look AI made and keeps the ring that moves as you scroll.

## Goals
- Keep the ring and the way it moves between sections. Give every move a reason.
- One idea per screen, big type, few boxes.
- Show the product working instead of describing it.
- Every fact on the page is true in the code.

Not a goal: new features, new prices, or changes inside the app.

## Approaches
1. Restyle the old page: new font and colors, same sections. Quick, but the text still sits on top of the ring and nothing explains it.
2. One night and the day after it, with the ring as an ignition coil (picked). It comes from the name and the logo, a sun clearing the horizon.
3. A light page like the Liquid Glass reference, with no night. Clean, but it loses the sunrise.

## How it works
- The ring is a wire coil. It is a filament across the first screen, a quarter of it heats up for each step of a message, it is a clock dial overnight, and it lights the sun where night meets day. It is the belt that the week's pictures stand on, and in the tools section it has one loop per tool.
- Night parts are navy (`.on-night`), day parts are paper (`.on-day`). Both set the same variables (`--fg`, `--muted`, `--line`, `--ground`), so a component works on either.
- A section says which pose it wants with `data-scene`, and keeps an empty place for the coil with `data-coil`. That is what keeps wires off the text. Poses are in `LOOKS` in `ring-engine.ts`.
- The paper's top edge is the horizon. The coil is drawn light and glowing above it, and in ink below it.
- Headings are BBH Hegarty (`.d1`, `.d2`, `.d3`), everything else is Schibsted Grotesk. A name in a script Hegarty does not cover falls back to bold.
- Text has an outline in the color of the page (`.coil-behind`), so wires that pass behind it never touch the letters. Anything with its own background turns that off.
- The five pictures in "It makes your posts and Canva designs" come from `layoutDesign`, the code that makes customers' designs, run on made up posts. The letters were turned into shapes, so no extra font loads.
- How each post goes out (`howItGoesOut`) and where the Canva design lives are read from the server's settings. Opening a sign in or adding the Canva keys changes the words by itself.
- Tools are grouped by the job Ignita does there (`jobs.ts`). A test fails when a new kind of tool has no job.
- Amber is for things you press, the hot part of the coil and the sun. Nothing else.

## Motion rules
Tokens are in `globals.css`: `--snappy` for buttons, `--smooth` for panels, `--slow` for the slip growing, `--bouncy` only when something is approved, `--stagger` between items, `--press` for a pressed button. Sections do not fade in as you scroll. With reduced motion the coil holds still and everything appears at once.

Effects used everywhere: the coil heats (scroll, pointer, a pulse when you point at a main button or approve), the sun comes up over its line (approved, an open answer), the headline lights up once, and buttons give when pressed.

## Copy rules
- Headings name what the section is about. No word in italics or color, no labels above headings.
- Say what happens and when: about two minutes, ten people, six checks, 10 PM to 7 AM.
- Reddit and Product Hunt open filled in and the founder presses post. The queue on the page says so.
- "Most popular" is gone from the Pro plan because there is no data behind it yet.
