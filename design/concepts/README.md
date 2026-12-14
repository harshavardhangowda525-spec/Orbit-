# Orbit redesign — five directions

Interactive phone prototypes for choosing Orbit's new look. Open them on the design canvas:
https://claude.ai/artifact/9dj37shEBmoFkv1WJkPfJw

| # | File | Direction |
|---|------|-----------|
| 1 | `Main.dc.html` | **Graphite**: near-black instrument panel, monospaced figures, one orange signal |
| 2 | `Paper.dc.html` | **Paper**: warm khata ledger, serif figures, frosted-white glass |
| 3 | `Liquid.dc.html` | **Liquid**: closest to iOS, colourful content under real glass, Crew orbiting the Pulse |
| 4 | `Console.dc.html` | **Console**: bright, dense operations desk (queue, day timeline, tables) |
| 5 | `Midnight.dc.html` | **Midnight**: chat-first; Today is a conversation with Orbit |

All five share:

- **Slide-to-switch tab bar** (`tabbar-logic.js`): drag the glass bubble along the bar or swipe the page.
  The bubble follows the finger, stretches with speed, magnifies the icon beneath it and springs into place.
  Tap and keyboard still work. Motion is turned off under `prefers-reduced-motion`.
- The same four places as today's phone nav (Today, Inbox, Money, Crew), plus a detached "Ask Orbit" button.
- Real demo data from `apps/api/src/scripts/seed.ts` (Glow Studio), so the comparison is about design, not content.

These are design files for the canvas, not app code. Once a direction is chosen, it is rebuilt in
`apps/web` on top of the existing APIs, auth and data.
