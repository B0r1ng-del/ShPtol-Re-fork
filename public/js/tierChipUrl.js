/**
 * The tier chip sprite for tier 1..6 — the official `img_chess_level_<n>.png` set, shared by the
 * shop card (Preact `TierChip`), the field's PIXI chip atlas and the item badges.
 *
 * ★ There is exactly ONE authoritative set. `cardLevel/cardLevel_<n>.png` is the same artwork
 *   re-encoded, but that directory is INCOMPLETE — it only has 0/1/3/4/6, so tiers 2 and 5
 *   silently fall back (2 was special-cased here, 5 dropped to the grey hand-drawn octagon).
 *   Do not point this function back at `cardLevel/` without filling it in first.
 *
 * ★ `theme.css` samples the tier accent colours (`--tier-1..6`) FROM these six files, so the
 *   sprites and the CSS colours are one palette — swapping the sprite set breaks that tie.
 *
 * @param {number} tier 1..6 (clamped; the set starts at 1, there is no level 0 sprite)
 * @returns {string} URL under /assets/ui/shopCard/
 */
export function tierChipUrl(tier) {
  const n = Math.max(1, Math.min(6, Number(tier) | 0 || 1));
  return `/assets/ui/shopCard/img_chess_level_${n}.png`;
}
