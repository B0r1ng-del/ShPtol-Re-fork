// Legacy catalog fields are adapted at the boundary. New entries describe the
// composition explicitly, so transparent decoration is distinct from a scene.
export function assistantPortrait(actor) {
  if (!actor) return null;
  const source = actor.portrait;
  const scrollScene = actor.id === 'char_2023_ling@nian#12';
  const fullScene = scrollScene || actor.id === 'char_1046_sbell2@ambienceSynesthesia#8';
  const springScene = actor.id === 'char_2025_shu@nian#11';
  const riverScene = actor.id === 'char_2025_shu@nlc#1';
  const effectKey = actor.nativeFx || ((springScene || riverScene) ? actor.id : null);
  return {
    id: actor.id,
    image: source?.image ?? actor.image,
    skeleton: source ? source.skeleton : actor.dynamic,
    focusBones: source?.focusBones,
    scene: source ? source.scene : actor.backdrop && { src: actor.backdrop, mode: fullScene ? 'cover' : 'overlay' },
    effects: source ? source.effects : effectKey && {
      key: effectKey,
      // This idle effect has a full-frame surface above the operator. Keep it
      // behind the portrait; an interaction still uses its authored ordering.
      idle: scrollScene || springScene || riverScene ? 'behind' : 'authored',
      replaceOverlay: springScene,
    },
  };
}

/** @param {any} portrait */
export function assistantPortraitIssues(portrait) {
  const issues = [];
  const asset = value => typeof value === 'string' && /^\/assets\/(?!.*(?:\\|%|(?:^|\/)\.\.?\/))[^#?]+(?:\?[^#]*)?$/.test(value);
  if (!portrait?.id) issues.push('An assistant ID is required');
  if (!asset(portrait?.image)) issues.push('A static image under /assets/ is required');
  if (portrait?.skeleton != null && (!asset(portrait.skeleton) || !/\.(skel|json)(\?|$)/i.test(portrait.skeleton))) {
    issues.push('The skeleton must be a .skel or .json under /assets/');
  }
  if (portrait?.scene && (!asset(portrait.scene.src) || !['cover', 'overlay'].includes(portrait.scene.mode))) {
    issues.push('The scene needs an asset URL and a cover or overlay mode');
  }
  if (portrait?.effects && (typeof portrait.effects.key !== 'string' || !portrait.effects.key ||
    !['authored', 'behind'].includes(portrait.effects.idle ?? 'authored'))) issues.push('The effects need a key and a valid idle layer');
  if (portrait?.focusBones !== undefined && (!Array.isArray(portrait.focusBones) || portrait.focusBones.length < 2 ||
    portrait.focusBones.some(name => typeof name !== 'string' || !name))) issues.push('Focus needs at least two named skeleton bones');
  return issues;
}
