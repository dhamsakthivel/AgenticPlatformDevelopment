# NSE F&O research desk

## Job of the page

Open a board or an NSE name, read the session figures, and write a research note. The figures are research context, not an order.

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
- 5% accent: `#C4841A` amber. Action buttons use amber fill and `#0E2240` navy text.
- Header stays `#0E2240` navy with `#F4EDE0` cream text.
- Price only: `#0F7A4A` up, `#B4233A` down.

## Typography

- Display: Fraunces, for the desk name and the board title. Weight 560. Line height 1.15. Letter spacing `-0.02em`.
- Body and controls: Source Sans 3. Size 14px. Line height 1.5. Letter spacing `0`.
- Figures: Source Sans 3 with `font-variant-numeric: tabular-nums`. Prices, strikes, and percentages stay in tabular figures.
- Labels: 11px, letter spacing `0.08em`, uppercase, secondary text color.
- Board prose stays within 68 characters where the column allows it.

## Layout

- Desktop: watchlist rail, board, and note rail. The board is the reading column. Supporting context stays in the rails.
- The board head pairs the title, one line of session context, and the primary action.
- Mobile: one column. Boards open from the side. Ask opens from the bottom. Controls stay at least 40px tall. Nothing clips sideways.

## States

Every control has default, hover, active, focus-visible, disabled, empty, loading, and error. Loading uses quiet placeholder bars. Errors stay in the board, in secondary text with the gold accent, and remain readable.

## Motion

Motion is short and interruptible. The market strip can be paused. `prefers-reduced-motion` turns animation off.

## Anti-patterns

- No neon cyan, purple, or pink gradients, and no glowing orbs.
- No green or red on navigation, buttons, or decoration. Those colors are only for price and direction.
- No heavy drop shadows, glass blur, or card-inside-card stacks.
- No marketing hero, invented testimonials, or filler slogans.
- No identical icon grids. Boards are tables, levels, and session notes.
