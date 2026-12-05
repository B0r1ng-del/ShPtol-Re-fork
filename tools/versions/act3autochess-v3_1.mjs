// tools/versions/act3autochess-v3_1.mjs — build profile of 规程·序列Ⅰ (act3autochess@V3_1).
export default Object.freeze({
  id: 'act3autochess@V3_1',
  season: 'act3autochess',
  pins: Object.freeze({
    default: 'act3autochess-v3_1',
  }),
  adapters: Object.freeze([]),
  research: 'docs/research/versions/act3autochess-v3_1/',
  tables: 'default',
  config: Object.freeze({
    hiddenCore: Object.freeze({ single: 350, multi: 1200 }),
    rules: Object.freeze({ equipHand: true, bondDraw: 'regulation' }),
  }),
  expect: Object.freeze({ bonds: 26, bands: 61, visibleNonDiy: 141, triggerDeviations: 'present' }),
});
