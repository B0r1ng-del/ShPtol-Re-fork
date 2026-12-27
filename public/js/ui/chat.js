// In-match text log and optional scrolling chat barrage.
import { useState, useEffect, useLayoutEffect, useRef } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { t } from '../../../shared/i18n.js';
import { CHAT_MAX_LEN, CHAT_BARRAGE_MS, CHAT_BARRAGE_KEEP, CHAT_BARRAGE_LANES } from '../../../shared/constants.js';

/** The seat whose `playerId` this is (store `room.seats`, `spectators`), or null when the room does not list them. */
export function speaker(room, playerId, myId) {
  const seats = Array.isArray(room?.seats) ? room.seats : [];
  const seat = seats.find((s) => s && s.playerId === playerId);
  if (seat) return { name: seat.name || t('博士'), seat: seat.seat | 0, isBot: !!seat.isBot, self: playerId === myId };
  if (Array.isArray(room?.spectators) && room.spectators.some((s) => s && s.playerId === playerId)) {
    return { name: t('观战者'), seat: 0, isBot: false, self: playerId === myId };
  }
  return { name: t('博士'), seat: 0, isBot: false, self: playerId === myId };
}

/** The moment a line was sent, as a short HH:MM stamp (the viewer's own clock — the window is not a log). */
export function stamp(at) {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * Position of one 弹幕 lane: which of the flat horizontal rows a line travels along, and how long it takes. Drawn from
 * the line's own `seq` (never `Math.random`), so the same message always travels the same lane — a re-render cannot make
 * a strip that is already crossing the screen jump to another row, and two clients that receive the same lines lay them
 * out the same way.
 * @param {number} seq the server's line counter
 * @returns {{ lane: number, sec: number }} `lane` = index into CHAT_BARRAGE_LANES, `sec` = crossing time
 */
export function barrageTrack(seq) {
  const n = Number.isInteger(seq) ? Math.abs(seq) : 0;
  return { lane: n % CHAT_BARRAGE_LANES, sec: CHAT_BARRAGE_MS / 1000 * (0.82 + ((n >> 4) % 5) * 0.045) };
}

/**
 * 聊天弹幕 (fork, 设置「聊天弹幕」): the room's `m.chat` lines cross the screen as danmaku strips — right to left, each
 * on its own flat lane, carrying the sender's NAME and the message. Display only: it renders the same `s.chat` the
 * window shows and changes nothing that is sent, so every client decides for itself whether it wants the layer.
 *
 * The name comes from the same `speaker()` the window uses (room seats, else 观战者), so the strip can never credit a
 * line to somebody the window would name differently. A line is dropped once its own crossing time has run out — the CSS
 * animation uses `forwards`, which would otherwise park the strip at the left edge for good.
 *
 * @param {{ lines?: any[], room: any, myId: string|null, on?: boolean }} props `lines` = store.chat ({ seq, playerId, text, at })
 */
export function ChatBarrage({ lines = [], room, myId, on = false }) {
  const [, bump] = useState(0);
  const now = Date.now();
  const live = (Array.isArray(lines) ? lines : [])
    .filter((l) => l && typeof l.text === 'string' && now - (Number.isFinite(l.at) ? l.at : now) < CHAT_BARRAGE_MS)
    .slice(-CHAT_BARRAGE_KEEP);
  const oldest = live[0] || null;
  useEffect(() => {
    if (!on || !oldest) return undefined;
    const left = (Number.isFinite(oldest.at) ? oldest.at : Date.now()) + CHAT_BARRAGE_MS - Date.now();
    const timer = setTimeout(() => bump((v) => v + 1), Math.max(50, left + 30));
    return () => clearTimeout(timer);
  }, [on, oldest && oldest.seq, live.length]);
  if (!on || !live.length) return null;
  return html`<div class="cbarrage" aria-hidden="true" data-testid="chat-barrage" style=${`--cb-lanes:${CHAT_BARRAGE_LANES}`}>
    ${live.map((l) => {
      const who = speaker(room, l.playerId, myId);
      const tr = barrageTrack(l.seq);
      return html`<span key=${l.seq} class=${`cbarrage__item ${who.self ? 'is-self' : ''}`}
        style=${`--cb-lane:${tr.lane}; --cb-sec:${tr.sec.toFixed(2)}s`}>
        <b class="cbarrage__name">${who.name}</b><span class="cbarrage__text">${l.text}</span>
      </span>`;
    })}
  </div>`;
}


const LIFE = 8000;
const colors = ['#a7ceff', '#b2eb68', '#ffc66d', '#d4adff'];

export function eventText(line) {
  switch (line.kind) {
    case 'merge': return t('进阶了干员「{name}」', { name: line.value });
    case 'shop': return t('将商店升级至 {level} 级', { level: line.value });
    case 'leaks': return t('第 {round} 回合漏敌 {count} 个', { round: line.round, count: line.value });
    case 'boss': return t('累计打掉领袖 {share}% 的生命值', { share: line.value });
    case 'cheat': return t('开启了作弊菜单');
    default: return line.text;
  }
}

export function ChatWindow({ lines = [], events = [], room, myId, open, onToggle, onSend, emote = null, disabled = false, enabled = true, hotkey }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [, refresh] = useState(0);
  const input = useRef(null), log = useRef(null), panel = useRef(null), follow = useRef(true);
  const now = Date.now();
  const list = [...events, ...(enabled ? lines : [])].sort((a,b) => a.at - b.at);
  const shown = open ? list : list.filter(l => now - l.at < LIFE).slice(-6);
  const expires = !open && shown.length ? shown[0].at + LIFE : 0;
  useEffect(() => {
    if (!expires) return;
    const timer = setTimeout(() => refresh(x => x + 1), Math.max(1, expires - Date.now() + 5));
    return () => clearTimeout(timer);
  }, [expires]);
  useLayoutEffect(() => {
    if (!open) return;
    follow.current = true;
    input.current?.focus({ preventScroll: true });
    const outside = e => { if (!panel.current?.contains(e.target)) onToggle(false); };
    const escape = e => {
      if (e.key !== 'Escape' || e.isComposing || e.keyCode === 229) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      setText('');
      onToggle(false);
    };
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', escape, true);
    };
  }, [open, onToggle]);
  useEffect(() => {
    if (log.current && follow.current) log.current.scrollTop = log.current.scrollHeight;
  }, [open, lines, events]);

  const submit = async e => {
    e.preventDefault();
    if (disabled || sending) return;
    const body = text.trim();
    if (!body) { onToggle(false); return; }
    setSending(true);
    try {
      if (await onSend(body) !== false) { setText(''); onToggle(false); }
      else input.current?.focus();
    } finally { setSending(false); }
  };
  const label = t('全局聊天');
  return html`<div ref=${panel} class=${open ? 'chat is-open' : 'chat is-folded'} data-testid="chat-window">
    <div class="chat__body">
      <div class="chat__log" ref=${log} role="log" aria-label=${label} data-testid="chat-log"
        onScroll=${e => { const el=e.currentTarget; follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 12; }}>
        <div class="chat__stack">
        ${shown.map(l => {
          const who = speaker(room, l.playerId, myId);
          return html`<div key=${(l.kind || 'say') + l.seq + ':' + l.at} data-testid="chat-line" class=${'chat__line ' + (l.kind || 'say')}
            style=${open ? null : { animationDelay: Math.min(0, l.at - now) + 'ms' }}>
            ${l.kind ? html`<span class="chat__channel">${l.kind === 'cheat' ? t('[提示]') : t('[战报]')} </span>` : null}
            <b style=${{ color: colors[who.seat % colors.length] }}>${l.name || who.name}</b>${l.kind ? ' ' : '：'}${eventText(l)}
          </div>`;
        })}
        </div>
      </div>
      ${open ? html`<form class="chat__form" onSubmit=${submit}>
        <input ref=${input} class="chat__input" value=${text} maxlength=${CHAT_MAX_LEN} autocomplete="off" enterkeyhint="send"
          data-testid="chat-input" placeholder=${label} aria-label=${label} disabled=${disabled} readOnly=${sending}
          onKeyDown=${e => {
            e.stopPropagation();
            if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) submit(e);
          }}
          onInput=${e => setText(e.currentTarget.value)} />
        <button type="submit" class="chat__send" data-testid="chat-send" disabled=${disabled || sending || !text.trim()}>${t('发送')}</button>
      </form>` : enabled ? html`<button class="chat__toggle" data-testid="chat-toggle" aria-label=${label} title=${label + ' (' + hotkey + ')'}
        onClick=${() => onToggle(true)}><span class="chat__toggle-plate" aria-hidden="true"></span><img class="chat__toggle-icon" src="/icons/chat-toggle-icon.png" alt="" draggable=${false} /><kbd class="chat__toggle-key">${hotkey}</kbd></button>` : null}
      ${open ? emote : null}
    </div>
  </div>`;
}
