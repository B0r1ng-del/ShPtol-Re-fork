/** Unity portraits use Y-up. Reflect the display container, not the rig: mirrored
 * world transforms corrupt NoRotationOrReflection face controls (Angelina alter).
 * Scope the setting synchronously so combat Spine instances keep their own convention.
 */
export function withAssistantCoordinates(P, fn) {
  const previous = P.spine.settings.yDown;
  P.spine.settings.yDown = false;
  try { return fn(); } finally { P.spine.settings.yDown = previous; }
}

export function createAssistantSpine(P, data) {
  const sp = withAssistantCoordinates(P, () => new P.spine.Spine(data));
  const update = sp.update;
  sp.update = function (dt) {
    return withAssistantCoordinates(P, () => update.call(this, dt));
  };
  return sp;
}

/** A spine .atlas names its texture page as a bare filename, so pixi fetches the page from
 * that unversioned URL -- it does not inherit the skeleton's ?v= cache-busting query.
 * Once a page image is resized (the un-rotation pass grows the sheet), a browser holding the
 * previous image under the versionless URL hands pixi a baseTexture of the old height, and
 * every region below the old bottom edge fails with
 *   Texture Error: frame does not fit inside the base Texture dimensions
 * which surfaces only as "Something went terribly wrong loading a spine .atlas file".
 * Stamp the skeleton's own query onto each page line so the texture shares the version the
 * atlas declares. Page lines are flush-left filenames; their keys are flush-left too, while
 * region names (also flush-left) are followed by indented keys -- that is the distinction. */
const versionAtlasPages = (text, query) => {
  if (!query) return text;
  const lines = text.split(/\r\n|\r|\n/);
  const pageName = /\.(?:png|webp|jpe?g)$/i;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line || /^\s/.test(line) || line.includes(':')) continue;
    if (!pageName.test(line.trim())) continue;
    const next = lines[i + 1] || '';
    if (!next || /^\s/.test(next) || !next.includes(':')) continue;
    if (line.includes('?')) continue;
    lines[i] = line + query;
  }
  return lines.join('\n');
};

/** A transient fetch failure must not remain cached as a broken portrait. */
export async function loadAssistantSpine(P, src, alive = () => true) {
  const load = async url => {
    const atlasUrl = url.replace(/\.(?:skel|json)(?=\?|$)/, '.atlas');
    const query = (url.match(/\?[^#]*/) || [''])[0].replace(/[?&]retry=1/g, '');
    const data = { spineAtlasFile: atlasUrl };
    if (query) {
      // Fetching the atlas here costs no extra request: pixi skips its own atlas load
      // when atlasRawData is supplied.
      try {
        const response = await fetch(atlasUrl);
        if (alive() && response.ok) data.atlasRawData = versionAtlasPages(await response.text(), query);
      } catch { /* keep atlasUrl and let pixi fetch it the default way */ }
    }
    return P.Assets.load({ src: url, data });
  };
  try { return await load(src); }
  catch (error) {
    if (!alive()) return null;
    if (!/Failed to fetch|NetworkError|ERR_NETWORK/.test(String(error))) throw error;
    return load(src + (src.includes('?') ? '&' : '?') + 'retry=1');
  }
}
