# NSE F&O research desk

## Job of the page

Open a board or an NSE name, read the session figures, and write a research note. The figures are research context, not an order.

## What this layout uses

The desk uses the light bento workspace where it fits a research screen: a cool canvas, white rails, a left board list, a center board, and a note rail. It does not add balances, transfers, card freezes, or contact payments. Those controls are not part of this desk.

## Color hierarchy

Default is light. Dark remains available.

### Light

- Canvas: `#F4F6FA`.
- Cards and rails: `#FFFFFF`.
- Inputs, pills, and inner tiles: `#F1F5F9`.
- Hairline: `1px solid #E2E8F0`. Elevation is only `0 1px 2px rgba(15, 23, 42, 0.04)`.
- Accent: `#2563EB` for the current board, primary buttons, and focus. Primary buttons use white text.
- Summary tints, used only on the research-gate figures: `#EFF6FF` sessions, `#FDF2F8` new shorts, `#ECFDF5` new longs.
- Text: `#0F172A` primary, `#475569` secondary. `#64748B` is not used for text, because it misses WCAG AA on the slate and pastel surfaces.
- Price only: `#047857` up, `#BE123C` down. `#059669` and `#E11D48` miss AA on the pastel cards, so the darker pair carries the figures.

### Dark

- Canvas `#0C1422`, panels `#141C2C`, accent `#C9A15B`.
- Price only: `#7DCEA0` up, `#E39AA3` down.

## Typography

- Plus Jakarta Sans for the desk name, board titles, and body.
- Figures, dates, and percentages use `font-variant-numeric: tabular-nums`.
- Body is 14px with line height 1.5.

## Shape and spacing

- Rails and board cards: 16px radius.
- Buttons, inputs, and pills: 12px radius.
- Bento gap: 16px.

## Layout

- Header is 64px: brand mark, Research badge, market strip, Search with `⌘K`, theme, and session.
- Desktop from 1280px: left rail 240px with board groups and the watchlist, center board, right note rail 320px.
- Below 1024px the board list opens from the side, Ask opens from the bottom, and summary cards scroll sideways.
- The research gate shows three tinted summary cards from the loaded session counts. The tables below stay the reading surface.

## Calls to action

- Primary: **Load** opens the typed NSE name. Micro-copy: research context, not an order.
- Secondary: **Search**.
- A board head keeps one primary action, usually Refresh.

## States

Default, hover, active, focus-visible, disabled, empty, loading, and error. Scan filters, direction side, and theme stay working controls. Reduced motion turns the market strip off.
