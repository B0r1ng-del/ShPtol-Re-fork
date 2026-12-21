// Compare the launcher's public URL inventory with the actual download plan.
// Paths are counted once, even when multiple records use the same asset.
export function planCoverage(paths, leaves, models, skipModel = () => false) {
  const jobs = new Set(), local = new Set();
  for (const { leaf } of leaves) for (const alt of leaf.alts || []) {
    if (alt.rel) jobs.add('/assets/' + alt.rel);
  }
  for (const model of models.values()) {
    const set = skipModel(model) ? local : jobs;
    for (const file of [model.skel, model.atlas, ...model.pngs]) if (file?.rel) set.add('/assets/' + file.rel);
  }
  const result = { planned: [], localOnly: [], outsidePlan: [] };
  for (const url of new Set(paths)) {
    let key = url;
    try { key = decodeURIComponent(url.split(/[?#]/)[0]); } catch { /* keep malformed URL for diagnostics */ }
    if (jobs.has(key)) result.planned.push(url);
    else if (local.has(key)) result.localOnly.push(url);
    else result.outsidePlan.push(url);
  }
  return result;
}
