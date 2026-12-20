import { CHAT_KEEP } from '../../../shared/constants.js';

let sequence = 0;

// The local HUD can learn about an event before its server echo.
export function appendNotice(lines, event, now = Date.now()) {
  const { kind, playerId, round } = event;
  if (kind === 'leaks' && !(event.value > 0)) return lines;
  if (kind === 'cheat' || kind === 'leaks') {
    const found = lines.find(l => l.kind === kind && l.playerId === playerId &&
      (kind === 'cheat' || l.round === round));
    if (found) {
      if (event.local || !found.local) return lines;
      return lines.map(l => l === found ? { ...l, ...event, local: false } : l);
    }
  }
  return [...lines.slice(1 - CHAT_KEEP), { ...event, at: now, seq: ++sequence }];
}

// Give each settled round a full display window once the following prep is visible.
export function showRoundNotices(lines, round, now = Date.now(), report = null) {
  if (report?.round === round && Array.isArray(report.players)) {
    for (const { playerId, name, value } of report.players) {
      lines = appendNotice(lines, { kind: 'leaks', round, playerId, name, value }, now);
    }
  }
  const due = l => l.kind === 'leaks' && l.round === round && !l.shownInPrep;
  if (!lines.some(due)) return lines;
  return lines.map(l => due(l) ? { ...l, at: now, shownInPrep: true } : l);
}
