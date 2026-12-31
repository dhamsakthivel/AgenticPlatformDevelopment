# NSE F&O research desk

## Job of the page

Open a board or an NSE name, read the session figures, and write a research note. The figures are research context, not an order.

## Audience and tone

The reader is checking an NSE futures and options session. The tone is quiet and specific. Labels name the board, the session, and the figure. The desk does not sell a trade.

## Color hierarchy

Default is midnight navy. Light mode is warm parchment. The split is 75% primary surface, 20% secondary surface, 5% accent.

### Dark

- 75% primary surface: `#0C1422` midnight navy canvas.
- 20% secondary surface: `#141C2C` rails and cards, `#1C2638` raised controls, hairline `rgba(232, 220, 196, 0.14)`.
- 5% accent: `#C9A15B` gold for the primary action, the current board, and focus.
- Text: `#F4EFE6` primary, `#C9BBA6` secondary. Both sit on the canvas and the panel.
- Price only: `#7DCEA0` up, `#E39AA3` down. These colors stay off buttons, navigation, and decoration.

### Light

- 75% primary surface: `#F3EBDD` parchment.
- 20% secondary surface: `#FBF6EE` panels, `#E7DCC8` raised controls, hairline `rgba(16, 36, 63, 0.14)`.
- 5% accent: `#C4841A` amber. Action buttons use amber fill and `#0E2240` navy text. Links use `#8A5A10`.
- Header stays `#0E2240` navy with `#F4EDE0` cream text.
- Price only: `#0F7A4A` up, `#B4233A` down.

## Typography

- Display: Fraunces, for the desk name and the board title. Weight 560. Line height 1.15. Letter spacing `-0.02em`.
- Body and controls: Source Sans 3. Size 14px. Line height 1.5. Letter spacing `0`.
- Figures: Source Sans 3 with `font-variant-numeric: tabular-nums`. Prices, strikes, and percentages stay in tabular figures.
- Labels: 11px, letter spacing `0.08em`, uppercase, secondary text color.
- Board prose stays within 68 characters where the column allows it.

## Navigation

- One sticky header row: desk name, market strip, Search, theme, and session.
- Four top-level board groups: Gate, Scans, Session, Market. Each group opens the boards inside it.
- Mobile: Boards opens a side drawer. Ask opens a bottom sheet. The header stays one row of controls that can wrap. Nothing clips sideways.

## Hero and surface

- The first screen is the research gate: board title, session line, and Refresh.
- The surface is static navy or parchment. There is no shader, canvas backdrop, or 3D stage. A moving backdrop would sit behind prices and tables.
- Reduced motion turns the market strip and board entrance off.

## Calls to action

- Primary: **Load** opens the typed NSE name. Micro-copy: research context, not an order.
- Secondary: **Search** opens the command palette for a board or a name.
- Board heads repeat one primary action, usually Refresh. Other cards do not repeat a call to action.

## Layout

- Desktop: watchlist rail, board, and note rail. The board is the reading column.
- 1280px and 1440px keep the board readable. The note rail drops below the board before the columns collide.
- Mobile at 375px and 768px is one column.

## States

Every control has default, hover, active, focus-visible, disabled, empty, loading, and error. Loading uses quiet placeholder bars. Errors stay in the board and remain readable.

## Anti-patterns

- No neon cyan, purple, or pink gradients, and no glowing orbs.
- No green or red on navigation, buttons, or decoration. Those colors are only for price and direction.
- No heavy drop shadows, glass blur, or card-inside-card stacks.
- No marketing hero, invented testimonials, or filler slogans.
- No identical icon grids. Boards are tables, levels, and session notes.
- No WebGL, shader, or scroll-scrubbed scene on a reading desk.
