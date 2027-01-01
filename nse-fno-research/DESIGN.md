# NSE F&O research desk

## Moodboard brief

The desk is the NSE F&O Intelligence Research Terminal for one reader. The job is to open a board or an NSE name, read the session figures, and write a research note. The voice is plain and specific. Figures are research context, not an order.

Visual anchors: semantic tokens in `app/tokens.css` (`--background`, `--card`, `--muted`, `--border`, `--primary`, `--destructive`) mapped into Tailwind. The navy shell and light research workspace stay. Surfaces stay flat. Dark theme covers the whole terminal through `[data-theme="dark"]` and `.dark`.

## Proportion

About 60% app and card surfaces, 30% borders and dividers, 10% blue accent.

## Color

Default is light. Dark uses the same roles.

### Light

- Shell: `#101827` header, `#142033` sidebar, `#172438` raised shell, `#29384C` shell borders.
- Workspace: `#F4F6FA`. Cards, tables, and the note rail: `#FFFFFF`. Secondary surface: `#F8FAFC`.
- Table header: `#F8FAFC`. Row hover: `#EFF6FF`.
- Card border and divider: `#E2E8F0`. Header rule: `1.5px solid #CBD5E1`.
- Text: `#172033` primary, `#334155` secondary, `#4B5C70` muted.
- Primary button: `#2563EB`, hover `#1D4ED8`, white text.
- Active nav: `#DBEAFE` with `#1D4ED8` text and a `#2563EB` bar.
- Active filter pill: `#0F172A` with white text.
- Bearish pill: `#991B1B` on `#FEE2E2`. Delta `#B91C1C`.
- Bullish pill: `#166534` on `#DCFCE7`. Delta `#15803D`.
- Flat pill: `#475569` on `#F1F5F9`.

### Dark

- Shell stays navy. Workspace: `#0B1220`. Cards: `#111827`. Zebra: `#161E2E`. Header: `#172438`. Hover: `#1E293B`.
- Card border and divider: `#29384C`. Header rule: `#475569`.
- Text: `#F1F5F9` primary, `#CBD5E1` secondary, `#94A3B8` muted.
- Primary button and active filter: `#2563EB`, with white text. Focus rings use `#3B82F6`.
- Active nav: `#172554` with `#93C5FD` text and a `#3B82F6` bar.
- Bearish pill: `#FCA5A5` on `#450A0A`. Delta `#F87171`.
- Bullish pill: `#86EFAC` on `#052E16`. Delta `#4ADE80`.
- Flat pill: `#94A3B8` on `#1E293B`.

## Typography

- IBM Plex Sans for the terminal name, board titles, and body. IBM Plex Mono for figures.
- Figures, dates, percentages, and open interest use `font-variant-numeric: tabular-nums`.
- Body is 14px with line height 1.5. Metric values are 18px so the figure leads the label.
- Notes and board prose stay within 72 characters.
- The desk chrome is `dir="ltr"`. A right-to-left span, if one appears, sets `dir="rtl"` on that span only.

## Shape and spacing

- Cards, tables, and metrics: 10px radius.
- Buttons, inputs, pills, menus, and toasts: 8–12px radius.
- Spacing follows a 4px grid. Bento gap: 16px.

## Layout

- Header stays compact: brand and tools on the first row, market ticker on the second. Search, theme, session, alerts, and the research menu stay in the header. Pause strip and ticker instruments live in the session note. Boards and Ask appear only below 1024px.
- The reversal cards stay visible. The alarm rule folds behind “How the reversal alarm is read”.
- Desktop from 1280px: left rail 240px with board groups and the watchlist, center board, right note rail 320px.
- Below 1024px the board comes first, the board list opens from the side, Ask opens from the bottom, and summary cards scroll sideways.
- Tables use sticky 12px uppercase headers in a strong column color: `#0B1220` in light mode and `#FFFFFF` in dark mode. Rows use zebra striping and a sticky identifier column. Long board notes fold behind “How this board is read”.
- Check 375px, 768px, 1280px, and 1440px for overflow and clipped headings.

## Calls to action

- Primary: **Load** opens the typed NSE name. Micro-copy: research context, not an order.
- Secondary: **Search**, **Refresh**, and **New chat**.
- A board head keeps one primary action, usually Refresh.

## Motion

- Transitions use transform and opacity, about 160–200ms, with ease-out `cubic-bezier(0.23, 1, 0.32, 1)` and no overshoot.
- A pressed button scales to 0.97. Coarse pointers get 44px targets on the main controls.
- The market strip pauses when the reader pauses it, and when the tab is hidden.
- Reduced motion turns off the strip, skeleton shine, board stagger, and drawer slides.

## Anti-patterns

- No neon gradients or floating glow orbs.
- No nested card-inside-card clutter.
- No identical icon-grid filler.
- No generic marketing copy.
- No balances, transfers, card freezes, or contact payments.

## States

Default, hover, active, focus-visible, disabled, empty, loading, and error. Scan filters, direction side, and theme stay working controls. Theme choice stays in `localStorage`.
