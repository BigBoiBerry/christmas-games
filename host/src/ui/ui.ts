// TV overlay UI: HTML/CSS screens over the WebGL canvas. Pure view — the show director calls it.
import QRCode from 'qrcode';
import type { PlayerProfile, RoundInfo, RoundKind } from '../../../shared/protocol';
import './tv.css';

export interface LobbyPlayer {
  profile: PlayerProfile;
  ready: boolean;
  vip: boolean;
  local: 'keyboard' | 'bot' | null;
}

export interface BoardRow {
  profile: PlayerProfile;
  place: number;
  detail: string;
  points: number;
  /** Bold side note, e.g. "+12" or "Crown bonus". */
  extra?: string;
  delta?: number; // rank change (+ = up)
  bar?: number; // 0..1
  crown?: boolean;
}

const KIND_LABEL: Record<RoundKind, string> = { race: 'Race', survival: 'Survival', team: 'Team', final: 'Final' };

/** Original inline control icons (stroke style, 24×24 viewbox). */
const CTRL_ICON: Record<string, string> = {
  move: '<path d="M2 12h20M12 2v20M9 5l3-3 3 3m4 4 3 3-3 3m-4 4-3 3-3-3M5 15l-3-3 3-3"/>',
  jump: '<path d="M4 13 12 4l8 9h-5v7H9v-7Z" fill="currentColor" stroke="none"/>',
  dive: '<path d="M3 14h6m-4 4h8M2 10h4m4 0 4 4 8-6-4-4Z"/><circle cx="20" cy="16" r="2" fill="currentColor" stroke="none"/>',
  grab: '<path d="M8 12V5a1.5 1.5 0 0 1 3 0v6-8a1.5 1.5 0 0 1 3 0v8-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-7 7c-4 0-6-3-10-9-1-2 1-4 3-2l2 2Z"/>',
};
const ctrlIcon = (name: string, label: string) =>
  `<span><svg aria-hidden="true" viewBox="0 0 24 24">${CTRL_ICON[name]}</svg>${label}</span>`;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function portraitHtml(p: PlayerProfile, cls = 'portrait') {
  const initial = esc((p.name.trim()[0] ?? '?').toUpperCase());
  const img = p.avatar.portraitUrl ? `<img src="${esc(p.avatar.portraitUrl)}" alt="">` : initial;
  return `<div class="${cls}" style="--c:${esc(p.color)}">${img}</div>`;
}

function h(html: string): HTMLElement {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
}

export class TvUi {
  readonly root: HTMLElement;
  private screen: HTMLElement;
  private hud: HTMLElement;
  private captions: HTMLElement;
  private netEl: HTMLElement;
  private lobbyEl: HTMLElement | null = null;
  private lobbyKey = '';
  private qrUrl = '';
  private timerEl: HTMLElement | null = null;
  private countEl: HTMLElement | null = null;
  private feedEl: HTMLElement | null = null;
  private captionToken = 0;
  private timers: { t: number; fn: () => void }[] = [];
  private clock = 0;

  constructor(parent: HTMLElement) {
    this.root = parent;
    this.screen = this.layer('screen');
    this.hud = this.layer('hud');
    this.captions = this.layer('captions');
    this.netEl = h(`<div class="net-status"></div>`);
    this.root.appendChild(this.netEl);
  }

  private layer(name: string) {
    const el = document.createElement('div');
    el.className = `layer ${name}`;
    this.root.appendChild(el);
    return el;
  }

  /** Schedule on the simulation clock (so ?shot=1 screenshots line up with game time). */
  after(sec: number, fn: () => void) {
    this.timers.push({ t: this.clock + sec, fn });
  }

  tick(dt: number) {
    this.clock += dt;
    if (!this.timers.length) return;
    const due = this.timers.filter((x) => x.t <= this.clock);
    if (!due.length) return;
    this.timers = this.timers.filter((x) => x.t > this.clock);
    for (const d of due) d.fn();
  }

  setNetStatus(text: string) {
    this.netEl.textContent = text;
  }

  clearCaptions() {
    this.captions.replaceChildren();
    this.captionToken++;
  }

  clearScreen() {
    this.screen.innerHTML = '';
    this.lobbyEl = null;
    this.lobbyKey = '';
  }

  // ---- lobby ------------------------------------------------------------------------
  showLobby(join: { url?: string; room?: string; offline: boolean }) {
    if (!this.lobbyEl) {
      this.clearScreen();
      this.lobbyEl = h(`
        <div class="lobby">
          <div class="logo"><span class="ribbon">CHRISTMAS</span><span class="big outline">GAMES</span><span class="sub">Run, jump, dive &amp; grab your way to the crown!</span></div>
          <div class="join card striped"></div>
          <div class="roster"></div>
          <div class="hint"></div>
        </div>`);
      this.screen.appendChild(this.lobbyEl);
      this.qrUrl = '';
    }
    const card = this.lobbyEl.querySelector('.join') as HTMLElement;
    const hint = this.lobbyEl.querySelector('.hint') as HTMLElement;
    if (join.offline || !join.url) {
      if (card.dataset.mode !== 'offline') {
        card.dataset.mode = 'offline';
        card.innerHTML = `
          <h2>Offline mode</h2>
          <div class="offline">
            <b>Player 1:</b> <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move · <kbd>Space</kbd> jump · <kbd>Shift</kbd> dive · <kbd>E</kbd> grab<br><br>
            <b>Player 2:</b> <kbd>←</kbd><kbd>↑</kbd><kbd>↓</kbd><kbd>→</kbd> move · <kbd>Enter</kbd> jump · <kbd>R-Shift</kbd> dive · <kbd>R-Ctrl</kbd> grab<br><br>
            Press your jump key to join.
          </div>`;
      }
      hint.innerHTML = `Press <kbd>G</kbd> to start the show`;
    } else {
      if (card.dataset.mode !== 'online' || this.qrUrl !== join.url) {
        card.dataset.mode = 'online';
        this.qrUrl = join.url;
        card.innerHTML = `<h2>Scan to join!</h2><div class="qr"></div><div class="url">${esc(join.url.replace(/^https?:\/\//, ''))}</div><div class="room">Room<b>${esc(join.room ?? '')}</b></div>`;
        const qr = card.querySelector('.qr') as HTMLElement;
        QRCode.toDataURL(join.url, { margin: 1, width: 512, errorCorrectionLevel: 'M', color: { dark: '#00205b', light: '#ffffff' } })
          .then((url) => {
            qr.innerHTML = `<img src="${url}" alt="QR code">`;
          })
          .catch(() => {
            qr.textContent = join.url ?? '';
          });
      }
      hint.innerHTML = `The <b>VIP</b> (first to join) presses <b>START</b> on their phone · or press <kbd>G</kbd>`;
    }
  }

  setLobbyPlayers(players: LobbyPlayer[]) {
    if (!this.lobbyEl) return;
    const key = JSON.stringify(players.map((p) => [p.profile.id, p.profile.name, p.profile.color, p.profile.avatar.status, p.profile.avatar.message, p.profile.avatar.portraitUrl, p.profile.connected, p.ready, p.vip]));
    if (key === this.lobbyKey) return;
    this.lobbyKey = key;
    const roster = this.lobbyEl.querySelector('.roster') as HTMLElement;
    roster.classList.toggle('full', players.length > 9);
    const existing = new Map<string, HTMLElement>();
    roster.querySelectorAll<HTMLElement>('.pcard').forEach((el) => existing.set(el.dataset.id!, el));
    roster.innerHTML = '';
    if (!players.length) {
      roster.appendChild(h(`<div class="waiting">Waiting for players…</div>`));
      return;
    }
    for (const p of players) {
      const a = p.profile.avatar;
      let st = 'Joined';
      let cls = '';
      if (p.local === 'bot') st = 'Bot';
      else if (p.local === 'keyboard') st = 'Keyboard';
      else if (a.status === 'pending') {
        st = a.message ? a.message.slice(0, 22) : 'Drawing you…';
        cls = 'pending';
      } else if (a.status === 'failed') st = a.faceUrl ? 'Selfie mode' : 'Selfie failed';
      else if (a.status === 'none') st = 'Take a selfie!';
      if (!p.profile.connected) {
        st = 'Reconnecting…';
        cls = '';
      } else if (p.ready && a.status !== 'pending' && a.status !== 'failed') {
        st = 'Ready ✓';
        cls = 'ready';
      }
      const el = h(`
        <div class="pcard card ${p.profile.connected ? '' : 'off'}" data-id="${esc(p.profile.id)}" style="--c:${esc(p.profile.color)}">
          ${p.vip ? '<span class="chip gold vip">VIP</span>' : ''}
          ${portraitHtml(p.profile)}
          <div class="name">${esc(p.profile.name)}</div>
          <div class="st ${cls}">${esc(st)}</div>
        </div>`);
      if (existing.has(p.profile.id)) el.style.animation = 'none';
      roster.appendChild(el);
    }
  }

  // ---- round intro / countdown -------------------------------------------------------------
  showIntro(info: RoundInfo) {
    this.clearScreen();
    this.hideHud();
    const card = h(`
      <div class="intro card striped">
        <div class="meta"><span class="chip">Round ${info.index} of ${info.total}</span><span class="chip ${info.kind === 'final' ? 'gold' : 'red'}">${KIND_LABEL[info.kind]}</span></div>
        <h1>${esc(info.title)}</h1>
        <div class="tagline">${esc(info.tagline)}</div>
        <div class="howto">${esc(info.howTo)}</div>
        <div class="controls">${ctrlIcon('move', 'Move')}${ctrlIcon('jump', 'Jump')}${ctrlIcon('dive', 'Dive')}${ctrlIcon('grab', 'Grab')}</div>
      </div>`);
    this.screen.appendChild(card);
  }

  countdown(n: number) {
    this.captions.querySelector('.countdown')?.remove();
    const el = h(`<div class="countdown"><span class="outline ${n === 0 ? 'go' : ''}">${n === 0 ? 'GO!' : n}</span></div>`);
    this.captions.appendChild(el);
    this.after(0.95, () => el.remove());
  }

  // ---- HUD ------------------------------------------------------------------------------------
  showHud(title: string, index: number, total: number) {
    this.hud.innerHTML = '';
    this.hud.appendChild(h(`<div class="hud-title card">Round ${index}/${total} · <b>${esc(title)}</b></div>`));
    const top = h(`<div class="hud-top"><div class="timer card">0:00</div></div>`);
    this.hud.appendChild(top);
    this.timerEl = top.querySelector('.timer');
    this.countEl = h(`<div class="hud-count card"></div>`);
    this.countEl.style.display = 'none';
    this.hud.appendChild(this.countEl);
    this.feedEl = h(`<div class="feed"></div>`);
    this.hud.appendChild(this.feedEl);
  }

  hideHud() {
    this.hud.innerHTML = '';
    this.timerEl = this.feedEl = this.countEl = null;
  }

  setTimer(sec: number) {
    if (!this.timerEl) return;
    const s = Math.max(0, Math.ceil(sec));
    const txt = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    if (this.timerEl.textContent !== txt) this.timerEl.textContent = txt;
    this.timerEl.classList.toggle('low', s <= 10);
  }

  setCounter(text: string | null) {
    if (!this.countEl) return;
    this.countEl.style.display = text ? '' : 'none';
    if (text && this.countEl.textContent !== text) this.countEl.textContent = text;
  }

  feed(text: string, color = '#888') {
    if (!this.feedEl) return;
    const el = h(`<div style="--c:${esc(color)}">${esc(text)}</div>`);
    this.feedEl.appendChild(el);
    while (this.feedEl.children.length > 6) this.feedEl.firstElementChild?.remove();
    this.after(5, () => {
      el.classList.add('out');
      this.after(0.5, () => el.remove());
    });
  }

  announce(text: string, durationSec = 2) {
    this.captions.querySelectorAll('.caption').forEach((c) => c.remove());
    const token = ++this.captionToken;
    const el = h(`<div class="caption outline">${esc(text)}</div>`);
    this.captions.appendChild(el);
    this.after(durationSec, () => {
      if (token !== this.captionToken) return;
      el.classList.add('out');
      this.after(0.36, () => el.remove());
    });
  }

  // ---- results / standings / podium ---------------------------------------------------------
  private rowsHtml(rows: BoardRow[], opts: { showDelta?: boolean; showBar?: boolean }) {
    return rows
      .map(
        (r, i) => `
        <div class="row ${r.crown ? 'crowned' : ''}" style="--c:${esc(r.profile.color)}; animation-delay:${(0.15 + i * 0.07).toFixed(2)}s">
          <div class="place ${r.place <= 3 ? `p${r.place}` : ''}">${r.place}</div>
          ${portraitHtml(r.profile)}
          <div class="nm">${esc(r.profile.name)}<small>${esc(r.detail)}</small>${opts.showBar ? `<div class="bar" style="width:${Math.round((r.bar ?? 0) * 100)}%"></div>` : ''}</div>
          ${opts.showDelta ? `<div class="delta ${r.delta && r.delta > 0 ? 'up' : r.delta && r.delta < 0 ? 'down' : ''}">${r.delta && r.delta > 0 ? '▲' : r.delta && r.delta < 0 ? '▼' : ''}</div>` : ''}
          <div class="pts">${r.points}${r.extra ? `<small>${esc(r.extra)}</small>` : ''}</div>
        </div>`,
      )
      .join('');
  }

  private board(title: string, subtitle: string, rows: BoardRow[], opts: { showDelta?: boolean; showBar?: boolean; teams?: { name: string; color: string; score: number }[] }) {
    this.clearScreen();
    this.hideHud();
    const perCol = rows.length > 6 ? Math.ceil(rows.length / 2) : rows.length;
    const teams = opts.teams?.length
      ? `<div class="teams">${opts.teams.map((t) => `<div class="team" style="--c:${esc(t.color)}">${esc(t.name)}<small>${t.score} pts</small></div>`).join('')}</div>`
      : '';
    this.screen.appendChild(h(`<div class="backdrop"></div>`));
    const el = h(`
      <div class="board card striped">
        <h2>${esc(title)}</h2>
        <div class="subtitle">${esc(subtitle)}</div>
        ${teams}
        <div class="rows" style="grid-template-rows: repeat(${perCol}, auto)">${this.rowsHtml(rows, opts)}</div>
      </div>`);
    this.screen.appendChild(el);
  }

  showResults(title: string, subtitle: string, rows: BoardRow[], teams?: { name: string; color: string; score: number }[]) {
    this.board(title, subtitle, rows, { teams });
  }

  showStandings(title: string, subtitle: string, rows: BoardRow[], hint?: string) {
    this.board(title, subtitle, rows, { showDelta: true, showBar: true });
    if (hint) this.screen.appendChild(h(`<div class="hint">${hint}</div>`));
  }

  showPodiumPlayer(row?: BoardRow, place?: string) {
    this.clearScreen();
    this.screen.appendChild(h('<div class="hint podium-skip"><kbd>N</kbd> Skip close-ups</div>'));
    if (!row) return;
    this.screen.appendChild(h(`
      <div class="podium-player">
        <span class="rank">${place}</span>
        <strong>${esc(row.profile.name)}</strong>
        <span class="total">${row.points} ${row.points === 1 ? 'point' : 'points'}</span>
      </div>`));
  }

  showPodium(champion: PlayerProfile, points: number, rows: BoardRow[], hint: string) {
    this.clearScreen();
    this.hideHud();
    this.screen.appendChild(
      h(`<div class="podium-banner"><span class="ribbon">CHAMPION</span><span class="champ outline">${esc(champion.name)}</span><span class="pts">${points} points</span></div>`),
    );
    const list = h(`<div class="podium-list">${this.rowsHtml(rows, {})}</div>`);
    list.querySelectorAll<HTMLElement>('.row').forEach((r) => r.classList.add('card'));
    this.screen.appendChild(list);
    this.screen.appendChild(h(`<div class="hint">${hint}</div>`));
    this.confetti(140);
  }

  confetti(n: number) {
    // Norwegian Christmas palette: deep red, navy, gold, white, cream.
    const colors = ['#ba0c2f', '#ffcf4a', '#00205b', '#ffffff', '#fff8ee', '#c98a12', '#1b4f9e'];
    // Rough 8-point star for paper-star confetti pieces.
    const starClip =
      'polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)';
    for (let i = 0; i < n; i++) {
      const c = document.createElement('div');
      c.className = 'confetti';
      c.style.left = `${Math.random() * 100}vw`;
      c.style.background = colors[i % colors.length];
      c.style.setProperty('--dx', `${(Math.random() - 0.5) * 30}vh`);
      c.style.setProperty('--rot', `${Math.round((Math.random() - 0.5) * 1440)}deg`);
      if (i % 3 === 0) {
        c.style.clipPath = starClip;
        c.style.width = c.style.height = '2.1vh';
        c.style.borderRadius = '0';
      }
      c.style.animationDuration = `${3 + Math.random() * 3}s`;
      c.style.animationDelay = `${Math.random() * 2.5}s`;
      this.captions.appendChild(c);
      window.setTimeout(() => c.remove(), 9000);
    }
  }
}
