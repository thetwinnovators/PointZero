// src/pointzero/design/components/AddTile.js — the one look of an "Add" tile
// in a list of cards (user, 2026-12-10: "give the add card/buttons a very
// light teal color with a teal font and dashed outline"; "the add button
// should always appear first on any list and should have the same design
// style"). Put the tile first in its list; add layout (size, padding,
// direction) beside this class.

export const ADD_TILE =
  'rounded-md border border-dashed border-primary bg-primary-tint/50 text-body font-semibold text-primary ' +
  'transition-[border-color,background-color] duration-150 ease-out-soft hover:bg-primary-tint ' +
  'disabled:cursor-not-allowed disabled:border-line disabled:bg-transparent disabled:text-ink-muted'
