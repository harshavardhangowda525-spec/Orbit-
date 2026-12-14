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

## Chosen direction: Liquid, plus onboarding and login

| File | Screen |
|------|--------|
| `Welcome.dc.html` | Four swipeable slides explaining Orbit: the Crew, never missing a customer, money sorted, you stay in charge. EN / हि / ಕ switch. |
| `Login.dc.html` | Log in / Create account in one glass card: Google, email + password, show/hide, strength meter, inline errors, forgot password, loading and success states. |
| `Setup.dc.html` | Business type (all 13 `BUSINESS_TYPES`), then "Fill it in for me" from a Google Maps, Instagram or website link. |
| `Live.dc.html` | "Your Orbit is live!": booking link with copy, counter QR, WhatsApp share, into the app. |

These follow the real flows in `apps/web/app/login` and `apps/web/app/onboarding`, using the copy in the locale files.

## Chat with your Crew (Liquid)

- `Chats.dc.html` (E): every Crew member as a conversation, with live and typing status, unread counts, a "Needs you" filter, an Ask Orbit entry, and a Chat tab in the dock.
- `Chat.dc.html` (F): one thread per agent. Drag the glass pill across the Crew strip to switch agents. Replies show "Thinking", tick off their steps, then stream in word by word with "Open …" buttons. It also has an inline approve-and-send card and hold-to-talk.
- `Call.dc.html` (G): hands-free call. The glass orb reacts to listening, thinking and speaking, with live captions, mute, end and "type instead".

Every one of these maps to what `/chat` already does (steps, opens, voice, CallScreen).
