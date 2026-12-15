import { readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseAtlas } from './assets/atlas.mjs';
import { pngSize } from './assets/formats.mjs';
import { parseSkel } from './assets/skel.mjs';
import { assistantPortrait, assistantPortraitIssues } from '../public/js/ui/assistant/manifest.js';
import { assistantAllowed, assistantSkinAllowed } from '../public/js/ui/assistantPolicy.js';

const web = fileURLToPath(new URL('../public/', import.meta.url));
const catalogPath = resolve(web, 'assets/lobby/catalog.json');
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const disk = url => resolve(web, '.' + url.split('?')[0]);

function validate(actor) {
  const portrait = assistantPortrait(actor);
  const issues = assistantPortraitIssues(portrait);
  if (issues.length) throw new Error(issues.join('. '));
  readFileSync(disk(portrait.image));
  if (portrait.scene) readFileSync(disk(portrait.scene.src));
  if (portrait.effects) {
    const registry = json(resolve(web, 'assets/lobby/native/files.json'));
    const prefab = registry.groups?.['fx/prefabs']?.[portrait.effects.key];
    if (!prefab) throw new Error(`No effects prefab is registered for ${portrait.effects.key}`);
    readFileSync(disk(prefab.path));
  }
  if (!portrait.skeleton) return 'static image';
  const skeleton = disk(portrait.skeleton);
  const atlas = skeleton.replace(/\.(skel|json)$/i, '.atlas');
  const { pages } = parseAtlas(readFileSync(atlas, 'utf8'));
  if (!pages.length) throw new Error(`No texture pages in ${atlas}`);
  const regions = new Set();
  for (const page of pages) {
    if (!/^[^/\\:]+\.(png|webp|jpe?g)$/i.test(page.name) || basename(page.name) !== page.name) throw new Error(`Invalid atlas page ${page.name}`);
    const bytes = readFileSync(resolve(dirname(atlas), page.name));
    const size = pngSize(bytes);
    const [width, height] = (page.fields.size || '').split(',').map(Number);
    if (!bytes.length || (size && page.fields.size && (size.width !== width || size.height !== height))) throw new Error(`Atlas size mismatch for ${page.name}`);
    for (const region of page.regions) regions.add(region);
  }
  if (skeleton.endsWith('.json')) {
    const model = json(skeleton);
    if (!Object.keys(model.animations || {}).length) throw new Error(`No animations in ${skeleton}`);
    return `Spine ${model.skeleton?.spine || 'JSON'}, ${pages.length} texture pages`;
  }
  const info = parseSkel(readFileSync(skeleton), regions);
  if (!info.animations.length) throw new Error(`No animations in ${skeleton}`);
  if (info.missingRegions.length) throw new Error(`Missing atlas regions: ${info.missingRegions.slice(0, 8).join(', ')}`);
  return `Spine ${info.version}, ${pages.length} texture pages, ${info.animations.join(', ')}`;
}

function register(file, apply, catalog) {
  const input = json(resolve(file));
  const index = catalog.actors.findIndex(a => a.id === input.id);
  const actor = { ...catalog.actors[index], ...input };
  if (!actor.id || typeof actor.name !== 'string' || !actor.name.trim() || !actor.portrait) {
    throw new Error('The entry needs id, name and an explicit portrait object');
  }
  if (!assistantAllowed(actor) || !assistantSkinAllowed(actor.id)) throw new Error(`${actor.id} is disabled by the lobby assistant policy`);
  if (actor.id.includes('@')) {
    const base = actor.id.split('@')[0];
    if (!catalog.actors.some(a => a.id === base && assistantAllowed(a))) throw new Error(`Register the base assistant ${base} first`);
    actor.baseId = base;
  }
  console.log(`${actor.id}: ${validate(actor)}`);
  if (!apply) return;
  if (index < 0) catalog.actors.push(actor);
  else catalog.actors[index] = actor;
  const temporary = `${catalogPath}.${randomUUID()}.tmp`;
  writeFileSync(temporary, JSON.stringify(catalog, null, 1).replaceAll('\n', '\r\n') + '\r\n', { flag: 'wx' });
  try { renameSync(temporary, catalogPath); }
  catch (error) { unlinkSync(temporary); throw error; }
  console.log(`Registered ${actor.name}. Reload the lobby and open 背景替换 → 主界面助理 to preview.`);
}

try {
  const [mode, argument, option] = process.argv.slice(2);
  if ((mode !== 'check' && mode !== 'register') || (mode === 'register' && !argument) || (option && option !== '--apply')) {
    throw new Error('Usage: node tools/assistant-catalog.mjs check [id] | register entry.json [--apply]');
  }
  const catalog = json(catalogPath);
  if (mode === 'register') register(argument, option === '--apply', catalog);
  else {
    const actors = catalog.actors.filter(a => argument ? a.id === argument : assistantPortrait(a)?.skeleton);
    if (!actors.length) throw new Error(`No assistants found for ${argument || 'the local catalog'}`);
    for (const actor of actors) {
      try { console.log(`${actor.id}: ${validate(actor)}`); }
      catch (error) { console.error(`${actor.id}: ${error.message}`); process.exitCode = 1; }
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
