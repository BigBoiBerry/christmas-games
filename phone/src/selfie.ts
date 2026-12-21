// Selfie editor: the player positions the photo behind a circular face guide (drag, pinch,
// slider, rotate), then the square around the guide is cropped and downscaled for upload.
// The server finds and crops the face itself, so the crop is deliberately generous.

const OUTPUT_MAX = 1024;       // the server expects <= 1024px JPEG
const PROXY_MAX = 1400;        // preview copy, keeps dragging smooth on old phones
const GUIDE = .6;              // guide circle diameter / viewport side
const CROP = 1.55;             // crop square side / guide diameter (hair + margin around the head)
const MAX_ZOOM = 5;            // relative to the auto-fit scale

export async function decodePhoto(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch { /* Older browsers: fall back to <img>, which applies EXIF itself. */ }
  const image = new Image();
  image.src = URL.createObjectURL(file);
  try { await image.decode(); } finally { URL.revokeObjectURL(image.src); }
  return image;
}

type Source = ImageBitmap | HTMLImageElement;
const sizeOf = (s: Source) => ({ w: 'naturalWidth' in s ? s.naturalWidth : s.width, h: 'naturalHeight' in s ? s.naturalHeight : s.height });

export class SelfieEditor {
  private ctx: CanvasRenderingContext2D;
  private canvas: HTMLCanvasElement;
  private slider: HTMLInputElement;
  private proxy: HTMLCanvasElement | Source;
  private w: number;
  private h: number;
  private rot = 0;           // quarter turns, clockwise
  private scale = 1;         // viewport px per source px
  private ox = 0;            // image centre relative to viewport centre
  private oy = 0;
  private size = 0;          // viewport side in CSS px
  private base = 1;          // auto-fit scale
  private pointers = new Map<number, { x: number; y: number }>();
  private gesture?: { dist: number; scale: number };
  private observer: ResizeObserver;
  private frame = 0;
  private disposed = false;

  private view: HTMLElement;

  constructor(private source: Source, root: ParentNode) {
    this.view = root.querySelector<HTMLElement>('.editor-view')!;
    const view = this.view;
    ({ w: this.w, h: this.h } = sizeOf(source));
    this.proxy = this.makeProxy();
    this.canvas = view.querySelector('canvas')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.slider = root.querySelector<HTMLInputElement>('.zoom input')!;
    this.slider.addEventListener('input', () => this.zoomTo(Number(this.slider.value) / 1000 * (this.max() - this.min()) + this.min()));
    view.addEventListener('pointerdown', this.down);
    view.addEventListener('pointermove', this.move);
    view.addEventListener('pointerup', this.up);
    view.addEventListener('pointercancel', this.up);
    view.addEventListener('wheel', this.wheel, { passive: false });
    this.observer = new ResizeObserver(() => this.layout());
    this.observer.observe(view);
    this.layout();
  }

  private makeProxy(): HTMLCanvasElement | Source {
    const k = Math.min(1, PROXY_MAX / Math.max(this.w, this.h));
    if (k === 1) return this.source;
    const c = document.createElement('canvas');
    c.width = Math.round(this.w * k);
    c.height = Math.round(this.h * k);
    c.getContext('2d')!.drawImage(this.source, 0, 0, c.width, c.height);
    return c;
  }

  /** Extent of the image after rotation. */
  private ext() { return this.rot % 2 ? { w: this.h, h: this.w } : { w: this.w, h: this.h }; }
  private cropSide() { return this.size * GUIDE * CROP; }
  // The photo must always cover the guide itself; the margin beyond it may show white padding
  // when the head is near the photo's edge.
  private min() { return this.base * GUIDE; }
  private max() { return this.base * MAX_ZOOM; }

  private fit() {
    const { w, h } = this.ext();
    this.base = this.size / Math.min(w, h);   // photo covers the whole viewport, hence the guide
    this.scale = this.base;
    this.ox = this.oy = 0;
  }

  private layout() {
    if (this.disposed) return;
    const size = this.view.clientWidth;
    if (!size || size === this.size) return;
    const first = !this.size;
    const ratio = first ? 1 : size / this.size;
    this.size = size;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = this.canvas.height = Math.round(size * dpr);
    if (first) this.fit();
    else { this.base *= ratio; this.scale *= ratio; this.ox *= ratio; this.oy *= ratio; }
    this.clamp();
    this.draw();
  }

  private clamp() {
    const { w, h } = this.ext();
    this.scale = Math.min(this.max(), Math.max(this.min(), this.scale));
    const c = this.size * GUIDE;
    const mx = Math.max(0, (w * this.scale - c) / 2);
    const my = Math.max(0, (h * this.scale - c) / 2);
    this.ox = Math.min(mx, Math.max(-mx, this.ox));
    this.oy = Math.min(my, Math.max(-my, this.oy));
    this.slider.value = String(Math.round((this.scale - this.min()) / (this.max() - this.min()) * 1000));
  }

  private paint(ctx: CanvasRenderingContext2D, image: CanvasImageSource, scale: number) {
    ctx.save();
    ctx.translate(this.ox, this.oy);
    ctx.rotate(this.rot * Math.PI / 2);
    ctx.scale(scale, scale);
    ctx.drawImage(image, -this.w / 2, -this.h / 2, this.w, this.h);
    ctx.restore();
  }

  private draw() {
    if (this.disposed) return;
    const { ctx, size } = this;
    const k = this.canvas.width / size;
    ctx.setTransform(k, 0, 0, k, size / 2 * k, size / 2 * k);
    ctx.fillStyle = '#fff';
    ctx.fillRect(-size / 2, -size / 2, size, size);
    ctx.imageSmoothingQuality = 'high';
    this.paint(ctx, this.proxy, this.scale);
  }

  private redraw() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw(); });
  }

  private zoomTo(scale: number, fx = 0, fy = 0) {
    const old = this.scale;
    this.scale = Math.min(this.max(), Math.max(this.min(), scale));
    const r = this.scale / old;
    this.ox = fx + (this.ox - fx) * r;   // keep the point under the fingers fixed
    this.oy = fy + (this.oy - fy) * r;
    this.clamp();
    this.redraw();
  }

  rotate() {
    this.rot = (this.rot + 1) % 4;
    this.fit();
    this.clamp();
    this.draw();
  }

  private local(e: PointerEvent) {
    const r = this.view.getBoundingClientRect();
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
  }

  private down = (e: PointerEvent) => {
    this.view.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, this.local(e));
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.gesture = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, scale: this.scale };
    }
  };

  private move = (e: PointerEvent) => {
    const prev = this.pointers.get(e.pointerId);
    if (!prev) return;
    const cur = this.local(e);
    this.pointers.set(e.pointerId, cur);
    if (this.pointers.size >= 2 && this.gesture) {
      const [a, b] = [...this.pointers.values()];
      // Pan by the movement of the midpoint, zoom by the change in finger distance.
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const moved = { x: (cur.x - prev.x) / 2, y: (cur.y - prev.y) / 2 };
      this.ox += moved.x;
      this.oy += moved.y;
      this.zoomTo(this.gesture.scale * Math.hypot(a.x - b.x, a.y - b.y) / this.gesture.dist, mid.x, mid.y);
    } else if (this.pointers.size === 1) {
      this.ox += cur.x - prev.x;
      this.oy += cur.y - prev.y;
      this.clamp();
      this.redraw();
    }
  };

  private up = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    this.gesture = undefined;
  };

  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    const r = this.view.getBoundingClientRect();
    this.zoomTo(this.scale * Math.exp(-e.deltaY * .002), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
  };

  /** Crops the square around the guide from the full-resolution photo and encodes a JPEG. */
  result(): Promise<Blob> {
    const side = this.cropSide() / this.scale;               // crop side in source px
    const out = Math.max(64, Math.min(OUTPUT_MAX, Math.round(side)));
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = out;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, out, out);
    ctx.imageSmoothingQuality = 'high';
    const k = out / this.cropSide();
    ctx.setTransform(k, 0, 0, k, this.cropSide() / 2 * k, this.cropSide() / 2 * k);
    this.paint(ctx, this.source, this.scale);
    return new Promise((resolve, reject) =>
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('JPEG encoding failed')), 'image/jpeg', .9));
  }

  destroy() {
    this.disposed = true;
    this.observer.disconnect();
    cancelAnimationFrame(this.frame);
    if ('close' in this.source) this.source.close();
  }
}
