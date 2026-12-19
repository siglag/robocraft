# Friday web: design

Taken from the reference dashboard video (8s, 1440×1080). This is a light, soft-grey workspace:

- Every panel is a slightly lifted surface on a warm grey ground.
- Pills carry the controls.
- Three bright signal colours (lime yellow, mint teal, sky cyan) only ever fill meters, lines and tinted rows.
- Black is reserved for the one action that matters on a panel and for "today".

The video's device frame and green backdrop are presentation only; the app fills the window.

## Ground and surfaces

| Token        | Hex                  | Use                                                                                                                                                                                       |
| ------------ | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--ground`   | `#e7e7e4`            | The page. Warm light grey, never pure white.                                                                                                                                              |
| `--panel`    | `#f1f2ee`            | Large panels (calendar, chart, impact, reports). Radius 28px, no border, a 1px inner highlight on top and a very soft drop (`0 1px 0 #fff inset, 0 18px 40px -28px rgb(40 40 30 / 18%)`). |
| `--raised`   | `#fbfbf8`            | Things sitting on a panel: popovers, the drafted message, the impact strip, the report card, pills. Radius 18–22px.                                                                       |
| `--white`    | `#ffffff`            | Active nav pill, icon buttons, selected chips.                                                                                                                                            |
| `--hairline` | `rgb(30 30 20 / 7%)` | Dividers under stat rows, dashed empty calendar days, chart grid.                                                                                                                         |
| `--ink`      | `#1c1c1a`            | Text and the black primary.                                                                                                                                                               |
| `--ink-2`    | `#4f4f4c`            | Labels, secondary text (6.6:1 on the ground).                                                                                                                                             |
| `--ink-3`    | `#686864`            | Axis labels, captions (4.5:1 on the ground).                                                                                                                                              |

Tinted rows in the queue rotate through three tints, keyed by the item (not by its position), so a row keeps its colour while the list changes:

| Token         | Hex       |
| ------------- | --------- |
| `--tint-mint` | `#e5fbea` |
| `--tint-lime` | `#f3fbe1` |
| `--tint-sky`  | `#e0f6fb` |

Signals: each colour means one thing everywhere it appears.

| Token          | Hex                         | Meaning                                    |
| -------------- | --------------------------- | ------------------------------------------ |
| `--lime`       | `#f2f61c` (meter `#fbff24`) | What you asked for, and your own activity  |
| `--teal`       | `#1ed79f` (text `#0e7656`)  | Done by Friday, success, "Sent"; ink on it |
| `--sky`        | `#62dcef`                   | Waiting or in progress                     |
| `--red`        | `#b44135` on `#fbe7e2`      | A fall vs. yesterday, failures, reject     |
| `--green-text` | `#117654` on `#ddf6e8`      | A rise vs. yesterday                       |

Every text colour meets WCAG AA, 4.5:1, on the darkest surface it sits on (the ground). Check new
pairs with coolors.co's contrast checker. Signal colours (lime, teal, sky) are fills: text on them
is ink, never white.

## Type

- **Manrope Variable** everywhere: one family. Light display numbers, regular body text, medium labels. The video's face is a geometric grotesk with an open `a` and flat terminals, and Manrope matches it.
- Numbers are always `tabular-nums`, so live counts don't jitter.

| Role                            | Size / line | Weight | Tracking |
| ------------------------------- | ----------- | ------ | -------- |
| Hero number (stat, impact)      | 44–52px / 1 | 400    | -0.03em  |
| Secondary big number            | 28px / 1    | 400    | -0.02em  |
| Panel title                     | 17px / 1.25 | 500    | -0.01em  |
| Section title ("Patient Queue") | 19px        | 500    | -0.01em  |
| Body / list name                | 14px / 1.35 | 500    | 0        |
| Label (beside a number, meters) | 13px        | 400    | 0        |
| Caption, panel subtitle, axis   | 11.5–12px   | 400    | 0        |
| Delta chip                      | 10.5px      | 500    | 0        |

- Sentence case only.
- No uppercase eyebrows.
- A unit sits beside its number at roughly 45% of the number's size, in `--ink-2` (`163` then `hrs`).

## Layout

```
┌ logo ─────────────── [ Overview  Recalls(12)  Schedule  Claims  Supplies ] ─── (🔔)(⚙)(avatar) ┐
│                                                                                              │
│ Queue title       │  38 New ·····(-11)   64 Today ·····(+22)   12 Canceled ·····(-3)         │
│ ( search       )  │  Weekly target   78% Utilization     80% Cancellation    24.9%           │
│ (All)(Booked)(…)  │  ███████████░░░░     █████████████░░     ███░░░░░░░░░░░░░                │
│ ┌ drafted card ┐  │ ┌ Calendar ──────────────┐ ┌ Line chart ─────────────────────────────┐  │
│ │  Send (black)│  │ │ 7×6 grid of day dots    │ │ hatched bands, 3 lines, tooltip + guide │  │
│ └──────────────┘  │ └─────────────────────────┘ └─────────────────────────────────────────┘  │
│ ┌ tinted row ──┐  │ ┌ Impact ─────────────────────────┐ ┌ Reports (stacked cards) ───────────┐ │
│ └──────────────┘  │ │ 163hrs  6,840$  37  + strip     │ │                                     │ │
```

- **Top bar** (88px tall):
  - Logo left.
  - The nav is one `--raised` pill rail, centred. The active item is a white pill with a soft shadow; count badges are tiny black pills.
  - Right: 48px white circular icon buttons and the avatar.
- **Left rail**, 270–300px: the queue. Title, a full-pill search with an outline, segmented filter pills (active is black), then cards with 10px gaps. A 2px teal scroll indicator runs on its right edge.
- **Main**, a 12-column grid:
  - Three stats across the top. Each stat has a hero number and label, a delta chip on the right, then a hairline, a label + percent row, and a 6px meter.
  - Then 2 panels (5/7), then 2 panels (7/5).
- Gaps: 16px between panels, 24px between the rail and the main area, 40px page padding at desktop.
- Below 1100px the rail moves above the main area; below 720px panels stack and the nav becomes a horizontally scrolling pill rail.

## Components

- **Pill button**:
  - 36px tall, `--raised` or white, radius full, 13px text.
  - A trailing caret for selects ("November ⌄").
  - Icon-only pills are 32–36px circles.
- **Primary**: black (`--ink`) full pill, 40px tall, white 13px medium text. On success it morphs in place to teal with a check and the past-tense label ("Send mail" becomes "Mail sent").
- **Delta chip**: `-11 vs last day`, red text on a pale red chip; a rise is green on pale green.
- **Meter**: 6px tall, radius full, track `rgb(0 0 0 / 5%)`, fill in its signal colour.
- **Calendar day**:
  - A 34px circle. Days with activity show a double check on a white disc; past days without activity show a dashed hairline circle.
  - Today is solid black with white text, the selected day is lime, a day with something scheduled is mint.
  - Clicking a day opens a `--raised` popover: the date, `67/ 80 slots booked`, a teal meter, and rows (dot, label, count) on `--panel`.
- **Line chart**:
  - Smooth monotone curves at 2px: one black, one teal, one lime-yellow.
  - Hatched vertical bands (45° 1px stripes at 7% ink) mark periods.
  - Dashed horizontal grid, axis labels in `--ink-3`.
  - Hovering or focusing shows a teal vertical guide, a dot on the teal line and a `--raised` card with the hero value (`+24.96%`) and a one-line caption.
- **Queue card** ("notched" tile, chosen from three prototypes):
  - A tinted tile, radius 26px, padding 16px. A round notch is cut out of its top-right corner (a 27px circle masked out, centred 24px in), and the black 44px yes button sits in it with a 5px ring of background around it: the action is part of the card's outline.
  - Row 1: a 36px white icon chip and who it's for (14px/500). Row 2: two lines of what Friday drafted (13px, `--ink-2`) and the age on the right (26px/400). Payments show the amount instead of the age, and their corner button is an arrow to sign on the Approvals page.
  - Tapping the tile unfolds the full draft by measured height (grid rows 0fr → 1fr, 220ms ease-out) with "Not this one" and "All details"; closed, that part is `inert`.
  - On yes the button turns teal with a popped check and the tile goes teal-soft for a beat, then leaves the list.
  - A finished item is a quiet one-line row: icon, who, and a "✓ Sent" (teal) or "Rejected" pill.
- **Stacked report cards**: three white cards stacked with offsets. The front card is a list item (title, caption, kebab); the cards behind it peek with a teal number.

## Motion

Taken from the video and checked against Emil Kowalski's rules.

| Moment                      | Purpose                  | How                                                                                                                                                                               |
| --------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Primary sends               | Feedback                 | Background black→teal and the label crossfades, 200ms `--ease-out`. The check scales from 0.6 with opacity.                                                                       |
| Sent card leaves            | Spatial consistency      | It is taken out of the layout at once, so its siblings close the gap together (FLIP via `<ViewTransition>`). The card fades and scales to 0.97 in 220ms `--ease-out`. No stagger. |
| Sent row arrives at the end | State                    | It enters with fade + 8px rise, 240ms.                                                                                                                                            |
| Live numbers                | State                    | Digits roll (each glyph slides 40% of its height with opacity), 300ms `--ease-out`. No animation under reduced motion.                                                            |
| Meter value change          | State                    | `transform: scaleX` from the left, 400ms `--ease-out`.                                                                                                                            |
| Day popover                 | Feedback                 | Scales from 0.96 at the clicked day (transform-origin at the trigger) + fade, 160ms. Exit 120ms.                                                                                  |
| Chart tooltip               | Feedback                 | Follows the pointer with no easing (it's tracking); appears with a 120ms fade.                                                                                                    |
| Nav pill                    | Spatial consistency      | The white indicator slides between items (shared element), 240ms `--ease-in-out`.                                                                                                 |
| Page change                 | Prevent a jarring change | Crossfade 160ms via the View Transition API; nothing slides.                                                                                                                      |

Curves: `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` and `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)`.

Never:

- `transition: all`
- `scale(0)`
- `ease-in`
- A stagger on high-frequency lists
- Hover motion without `(hover: hover) and (pointer: fine)`

Reduced motion keeps the crossfades and drops movement.

## Words

Friday's words, not the reference's. Each panel title says what it is:

- "Waiting on you"
- "Done today"
- "Messages sent"
- "Activity"
- "Friday's week"
- "Routines"

Numbers come from the account's own data, never invented. An empty panel says what will fill it ("Nothing waiting. When Friday needs a yes, it lands here.").
