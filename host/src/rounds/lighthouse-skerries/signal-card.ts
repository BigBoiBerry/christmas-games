// Big "STAND ON …" card at the top centre of the TV while a signal counts down: the marking's
// symbol in a disc whose coloured ring drains, its name in its colour, and the seconds left.
// A round-owned DOM overlay (one canvas, no draw calls); removed on dispose.
import { haloSymbol, type Marking } from './symbols';

const W = 1120;
const H = 260;

/** Card size on screen (vh). */
const CARD_TOP = 11;
const CARD_H = 14.5;
const CARD_W = (CARD_H * W) / H;
const SIDE = 3;

export type CardSpot = 'center' | 'left' | 'right';

export class SignalCard {
  private el: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private key = '';
  private shown = false;
  private spot: CardSpot = 'center';

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'lh-signal-card';
    Object.assign(this.el.style, {
      position: 'fixed',
      left: '50%',
      top: `${CARD_TOP}vh`,
      height: `${CARD_H}vh`,
      aspectRatio: `${W} / ${H}`,
      transform: 'translateX(-50%) scale(0)',
      transformOrigin: '50% 30%',
      transition: 'left 0.25s ease-out',
      pointerEvents: 'none',
      zIndex: '30',
      display: 'none',
      filter: 'drop-shadow(0 1.2vh 2.4vh rgba(0,19,56,0.45))',
    } satisfies Partial<CSSStyleDeclaration>);
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    Object.assign(this.canvas.style, { width: '100%', height: '100%', display: 'block' });
    this.el.appendChild(this.canvas);
    document.body.appendChild(this.el);
  }

  /**
   * Keep the card off a screen circle (CSS px), e.g. the safe rock's floating sign: top centre
   * unless that covers it, else whichever top corner is clear.
   */
  avoid(circle: { x: number; y: number; r: number } | null) {
    const vh = window.innerHeight / 100;
    const vw = window.innerWidth;
    const rect = (spot: CardSpot) => {
      const w = CARD_W * vh;
      const x0 = spot === 'center' ? vw / 2 - w / 2 : spot === 'left' ? SIDE * vh : vw - SIDE * vh - w;
      return { x0, x1: x0 + w, y0: CARD_TOP * vh, y1: (CARD_TOP + CARD_H) * vh };
    };
    const hits = (spot: CardSpot) => {
      if (!circle) return false;
      const r = rect(spot);
      const dx = Math.max(r.x0 - circle.x, 0, circle.x - r.x1);
      const dy = Math.max(r.y0 - circle.y, 0, circle.y - r.y1);
      return Math.hypot(dx, dy) < circle.r;
    };
    const order: CardSpot[] = circle && circle.x < vw / 2 ? ['center', 'right', 'left'] : ['center', 'left', 'right'];
    this.spot = order.find((s) => !hits(s)) ?? 'center';
    const w = CARD_W * vh;
    const left = this.spot === 'center' ? vw / 2 : this.spot === 'left' ? SIDE * vh + w / 2 : vw - SIDE * vh - w / 2;
    this.el.style.left = `${((left / vw) * 100).toFixed(2)}vw`;
  }

  /** pop: 0..1 entrance progress; fade: 1 = fully visible. */
  show(m: Marking, left: number, total: number, pop: number, fade = 1) {
    if (!this.shown) {
      this.el.style.display = 'block';
      this.shown = true;
    }
    // Overshooting pop-in.
    const p = Math.min(1, Math.max(0, pop));
    const s = p >= 1 ? 1 : 1 + 2.2 * Math.pow(p - 1, 3) + 1.2 * Math.pow(p - 1, 2);
    this.el.style.transform = `translateX(-50%) scale(${s.toFixed(3)})`;
    this.el.style.opacity = fade.toFixed(3);
    this.draw(m, left, total);
  }

  hide() {
    if (!this.shown) return;
    this.shown = false;
    this.el.style.display = 'none';
  }

  private draw(m: Marking, left: number, total: number) {
    const n = Math.max(0, Math.ceil(left - 1e-3));
    const frac = Math.max(0, Math.min(1, left / total));
    const key = `${m.key}|${n}|${Math.round(frac * 60)}`;
    if (key === this.key) return;
    this.key = key;
    const c = this.canvas.getContext('2d')!;
    c.clearRect(0, 0, W, H);
    const font = (px: number, w = 700) => `${w} ${px}px "Fredoka Variable", "Fredoka", system-ui, sans-serif`;

    // Card: cream, navy border, a band of the marking colour down the left.
    const r = 46;
    const card = () => {
      c.beginPath();
      c.roundRect(6, 6, W - 12, H - 12, r);
    };
    card();
    c.fillStyle = '#fff8ee';
    c.fill();
    c.save();
    card();
    c.clip();
    c.fillStyle = m.color;
    c.fillRect(0, 0, H + 10, H);
    c.restore();
    card();
    c.lineWidth = 8;
    c.strokeStyle = '#00205b';
    c.stroke();

    // Disc with the symbol and the draining ring.
    const cx = H / 2 + 10;
    const cy = H / 2;
    const R = 104;
    c.beginPath();
    c.arc(cx, cy, R, 0, Math.PI * 2);
    c.fillStyle = '#ffffff';
    c.fill();
    c.lineWidth = 15;
    c.strokeStyle = 'rgba(0,32,91,0.15)';
    c.beginPath();
    c.arc(cx, cy, R - 12, 0, Math.PI * 2);
    c.stroke();
    c.strokeStyle = m.color;
    c.beginPath();
    c.arc(cx, cy, R - 12, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
    c.stroke();
    haloSymbol(c, m, cx, cy, R * 1.32);

    // Countdown number on the right.
    const nx = W - 118;
    c.beginPath();
    c.arc(nx, cy, 86, 0, Math.PI * 2);
    c.fillStyle = n <= 1 ? '#ba0c2f' : '#00205b';
    c.fill();
    c.font = font(132, 800);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#ffffff';
    c.fillText(String(n), nx, cy + 8);

    // "STAND ON" + the name, fitted between the disc and the number.
    const x0 = H + 44;
    const x1 = nx - 104;
    const mid = (x0 + x1) / 2;
    c.textAlign = 'center';
    c.font = font(46, 700);
    c.fillStyle = '#1b2447';
    c.fillText('STAND ON', mid, 70);
    let size = 104;
    c.font = font(size, 800);
    while (c.measureText(m.name).width > x1 - x0 && size > 50) {
      size -= 4;
      c.font = font(size, 800);
    }
    c.lineJoin = 'round';
    c.lineWidth = 12;
    c.strokeStyle = '#1b2447';
    c.strokeText(m.name, mid, 166);
    c.fillStyle = m.color;
    c.fillText(m.name, mid, 166);
  }

  dispose() {
    this.el.remove();
  }
}
