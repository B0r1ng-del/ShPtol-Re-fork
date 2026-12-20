// Rebuild only the path index from assets already present on this machine.
// The saved digest protects hand-edited catalogs, including additions made after setup.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { alternatePortrait } from '../../shared/assistantPaths.js';
import { parseAtlas } from './atlas.mjs';

const hash = text => createHash('sha256').update(text).digest('hex');
const template = new URL('./lobby-index.json', import.meta.url);
const strip = url => url.split(/[?#]/)[0];

export function buildLobbyIndex(assetsDir, manifest, index = null) {
  const plan = index || JSON.parse(fs.readFileSync(template, 'utf8'));
  const local = url => {
    if (typeof url !== 'string' || !url.startsWith('/assets/')) return null;
    const rel = strip(url).slice(8);
    if (rel.split('/').some(part => !part || part === '.' || part === '..' || /[\\:%]/.test(part))) return null;
    const target = path.join(assetsDir, rel);
    const st = fs.statSync(target, { throwIfNoEntry: false });
    return st?.isFile() && st.size > 0 ? target : null;
  };
  const modelReady = url => {
    if (!local(url)) return false;
    const atlas = local(strip(url).replace(/\.(skel|json)$/i, '.atlas'));
    if (!atlas) return false;
    const { pages } = parseAtlas(fs.readFileSync(atlas, 'utf8'));
    return pages.length > 0 && pages.every(p => local(path.posix.dirname(strip(url)) + '/' + p.name));
  };
  const actors = [], missing = [];
  for (const entry of plan.actors) {
    const { id, name, baseId, nativeFx } = entry;
    const char = manifest?.chars?.[baseId || id];
    const image = [entry.image, char?.portraitE2, char?.portrait].find(local);
    if (!image) { missing.push(entry.image); continue; }
    const dialogues = [];
    for (const voiceId of ['CN_001', 'CN_002', 'CN_003', 'CN_004', 'CN_036']) {
      const audioByLang = {};
      for (const lang of ['cn', 'jp']) {
        const url = '/assets/audio/voice/' + lang + '/' + (baseId || id) + '/' + voiceId.toLowerCase() + '.mp3';
        if (local(url)) audioByLang[lang] = url;
      }
      if (Object.keys(audioByLang).length) dialogues.push({ voiceId, audioByLang });
    }
    const actor = { id, name, baseId, image, dialogues };
    if (entry.dynamic) {
      const url = [entry.dynamic, alternatePortrait(entry.dynamic)].find(modelReady);
      if (url) actor.dynamic = url;
      else missing.push(entry.dynamic);
    }
    if (entry.backdrop) {
      if (local(entry.backdrop)) actor.backdrop = entry.backdrop;
      else missing.push(entry.backdrop);
    }
    if (nativeFx && local('/assets/lobby/native/files.json')) actor.nativeFx = nativeFx;
    actors.push(actor);
  }
  const backgrounds = plan.backgrounds.filter(b => local(b.image)).map(b => ({
    ...b, thumb: local(b.thumb) ? b.thumb : b.image,
    weather: ['rain','snow'].includes(b.weather) && local('/assets/lobby/' + b.weather + '.webp') ? b.weather : 'none',
  }));
  if (!backgrounds.length) missing.push('lobby/backgrounds');
  return { actors, backgrounds, missing };
}

export function ensureLobbyIndex(assetsDir, manifest, index = null) {
  const file = path.join(assetsDir, 'lobby/catalog.json');
  const stamp = file + '.generated.sha256';
  const previous = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  if (previous !== null && (!fs.existsSync(stamp) || fs.readFileSync(stamp, 'utf8') !== hash(previous))) {
    return { status: 'preserved' };
  }
  const { actors, backgrounds, missing } = buildLobbyIndex(assetsDir, manifest, index);
  if (!actors.length) return { status: 'empty', missing };
  const text = JSON.stringify({ actors, backgrounds, missing }, null, 1) + '\n';
  if (text === previous) return { status: 'unchanged', missing };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(temp, text, { flag: 'wx' });
  try {
    if (previous === null) fs.linkSync(temp, file);
    else if (hash(fs.readFileSync(file, 'utf8')) === hash(previous)) fs.renameSync(temp, file);
    else return { status: 'preserved' };
    fs.writeFileSync(stamp, hash(text));
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
  return { status: 'generated', actors: actors.length, backgrounds: backgrounds.length, missing };
}
