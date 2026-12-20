// Read-only acceptance check. Isolated builds must not borrow resources
// from public/assets, even if those resources happen to exist on this PC.
import path from 'node:path';
import { checkLocal, ROOT } from './setup.mjs';

const base = process.argv[2] ? path.resolve(process.argv[2]) : null;
const report = checkLocal(base ? {
  assetsDir: path.join(base, 'assets'),
  manifestPath: path.join(base, 'local-assets.json'),
  fxPath: path.join(base, 'local-fx.json'),
} : {});
const ok = !report.stale && report.fx.state === 'ok' && report.board3d && report.tiles;
console.log(JSON.stringify({
  root: base || ROOT, ok, manifest: report.manifest, entries: report.count,
  countMismatch: report.countMismatch, missingGroups: report.missingGroups,
  scenes: report.sceneStagesHave, sceneVersionStale: report.sceneVersionStale,
  board3d: report.board3d, boardTiles: report.tiles,
  effects: report.fx, interface: report.uiExtras, files: report.files,
}, null, 2));
if (!ok) process.exitCode = 1;
