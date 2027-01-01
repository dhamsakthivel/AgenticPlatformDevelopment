# NSE F&O research desk

## Moodboard brief

The desk is a light research workspace for one reader. The job is to open a board or an NSE name, read the session figures, and write a research note. The voice is plain and specific. Figures are research context, not an order.

Visual anchors: a cool paper canvas, white rails, a cobalt brand mark, three pastel session cards, and dense tables. Surfaces stay flat. There is no grain overlay, photography, or illustration.

Archetype in use: light bento dashboard, only where a research screen needs a rail, a board, and a note. Editorial reader, camera tracker, and marketing showcase do not apply.

## Proportion

About 75% canvas and white cards, 20% muted tiles and hairlines, 5% cobalt accent.

## Color

Default is light. Dark remains available.

### Light

- Canvas: `#F4F6FA`.
- Cards and rails: `#FFFFFF`.
- Inputs, pills, and inner tiles: `#F1F5F9`.
- Hairline: `1px solid #E2E8F0`. Elevation is only `0 1px 2px rgba(15, 23, 42, 0.04)`.
- Accent: `#2563EB` for the current board, primary buttons, and focus. Primary buttons use white text. Hover is `#1D4ED8`.
- Summary tints, used only on the research-gate figures: `#EFF6FF` sessions, `#FDF2F8` new shorts, `#ECFDF5` new longs.
- Text: `#0F172A` primary, `#475569` secondary. `#64748B` is not used for text, because it misses WCAG AA on the slate and pastel surfaces.
- Price only: `#047857` up, `#BE123C` down. `#059669` and `#E11D48` miss AA on the pastel cards, so the darker pair carries the figures.
- Table hover: `#F8FAFC`. Header rule: `#CBD5E1`. Active filter count: `#EFF6FF` with `#2563EB` ink.
- Errors use `#BE123C`.

### Dark

- Canvas `#0C1422`, panels `#141C2C`, accent `#C9A15B`.
- Price only: `#7DCEA0` up, `#E39AA3` down.

## Typography

- Plus Jakarta Sans for the desk name, board titles, and body.
- Figures, dates, and percentages use `font-variant-numeric: tabular-nums`.
- Body is 14px with line height 1.5.
- Notes and board prose stay within 72 characters.
- The desk chrome is `dir="ltr"`. A right-to-left span, if one appears, sets `dir="rtl"` on that span only.

## Shape and spacing

- Rails and board cards: 16px radius.
- Buttons, inputs, pills, menus, and toasts: 12px radius.
- Bento gap: 16px.

## Layout

- Header stays at five top-level items: brand, market strip, Search, theme, and session. Pause strip lives in the session note. Boards and Ask appear only below 1024px.
- Desktop from 1280px: left rail 240px with board groups and the watchlist, center board, right note rail 320px.
- Below 1024px the board comes first, the board list opens from the side, Ask opens from the bottom, and summary cards scroll sideways.
- The research gate shows three tinted summary cards from the loaded session counts. Session dates wrap. The tables below stay the reading surface.
- Tables sit on white inside the canvas. Headers are 11px, uppercase, tracking 0.08em, on `#F1F5F9`, sticky, with a stronger rule under the head. Rows use 8px 10px padding, horizontal hairlines only, and `#F8FAFC` hover. Text stays left. Figures, dates, and percentages stay right with tabular numbers. The identifier column stays sticky while a wide table scrolls. Tables with more than seven columns get a light even-row tint.
- Scan side and direction side are segmented filter tabs on `#F1F5F9`, with a white active pill and compact count badges. Symbol-board section jumps use one underline in `#2563EB`.
- Status words use a tinted pill: `#047857` on `#ECFDF5`, `#BE123C` on `#FDF2F8`.
- Check 375px, 768px, 1280px, and 1440px for overflow and clipped headings.

## Calls to action

- Primary: **Load** opens the typed NSE name. Micro-copy: research context, not an order.
- Secondary: **Search**.
- A board head keeps one primary action, usually Refresh.

## Motion

- Transitions use transform and opacity, about 160–200ms, with no overshoot.
- The market strip pauses when the reader pauses it, and when the tab is hidden.
- Reduced motion turns off the strip, skeleton shine, board stagger, and drawer slides.

## Anti-patterns

- No neon gradients or floating glow orbs.
- No nested card-inside-card clutter.
- No identical icon-grid filler.
- No generic marketing copy.
- No balances, transfers, card freezes, or contact payments.

## States

Default, hover, active, focus-visible, disabled, empty, loading, and error. Scan filters, direction side, and theme stay working controls.
