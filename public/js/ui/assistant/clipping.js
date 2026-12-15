/**
 * Clipping hygiene for pixi-spine 4.0.6.
 *
 * A slot's clipping container is created when the slot first shows a ClippingAttachment and is
 * NEVER removed when a later attachment timeline swaps the slot to a mesh or a region. From then
 * on, in SpineBase.update's grouping loop, `slot.currentGraphics && slot.getAttachment()` stays
 * true for that slot, so every following slot keeps being parented into the stale container,
 * while its mask polygon is no longer written (only the Clipping branch calls updateGraphics).
 *
 * Measured on 夕·青玉砚 (char_2015_dusk@nian#12): setup pose gives Xi_R_EyeWhite2 (a clipping
 * polygon), the Idle timeline swaps the slot to Xi_R_EyeWhite (a mesh, the eye white). The stale
 * container then holds 452 slots — the whole face included — behind a mask whose polygon has 0
 * points. Removing the masks restores the face (147583 px, 6.56 % of the framebuffer).
 *
 * The fix is scoped to the stale case only: a slot whose current attachment is a clipping
 * attachment keeps its container untouched.
 */
export function releaseStaleClipping(sp) {
  let released = 0;
  for (const slot of sp.skeleton.slots) {
    const att = slot.getAttachment();
    if (!slot.currentGraphics) continue;
    if (att && att.type === 6) continue; // still a clipping attachment: healthy
    const container = slot.clippingContainer;
    if (container) {
      container.renderable = true;
      container.mask = null;
      // The slots parented into the stale container are re-parented by the next update, once
      // currentGraphics is gone the grouping loop takes the plain branch for this slot.
    }
    slot.currentGraphics = null;
    slot.clippingContainer = null;
    released++;
  }
  return released;
}
