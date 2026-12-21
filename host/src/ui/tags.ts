// Name tags and floating texts: HTML elements positioned over the canvas (no draw calls).
import * as THREE from 'three';
import type { PlayerController } from '../player/controller';

interface Floater {
  el: HTMLElement;
  player: PlayerController;
  text: string;
  age: number;
  life: number;
  x: number;
  /** Extra px lift so floaters spawned together don't stack on top of each other. */
  lift: number;
  placed: boolean;
  sx: number;
  sy: number;
}

const SCORE_TEXT = /^[+\-−\d]/;

const _p = new THREE.Vector3();

export class TagLayer {
  readonly el: HTMLElement;
  private tags = new Map<string, HTMLElement>();
  private floaters: Floater[] = [];
  private seen = new Set<string>();
  enabled = true;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'layer tags';
    parent.appendChild(this.el);
  }

  private tagFor(p: PlayerController) {
    let t = this.tags.get(p.id);
    if (!t) {
      t = document.createElement('div');
      t.className = 'tag';
      this.el.appendChild(t);
      this.tags.set(p.id, t);
      t.style.setProperty('--c', p.profile.color);
    }
    if (t.textContent !== p.profile.name) t.textContent = p.profile.name;
    return t;
  }

  /** Last time (ms, sim clock) a caption was shown per player+text. */
  private lastShown = new Map<string, number>();
  private clock = 0;

  /**
   * Floating label above a player. Captions ("Checkpoint!") are de-duplicated: the same text
   * for the same player is ignored for 2.5 s, and when several players trigger it together
   * only one caption stays on screen nearby. Scores ("+1") always show but stagger upward.
   */
  floatText(p: PlayerController, text: string, color?: string) {
    const caption = !SCORE_TEXT.test(text);
    if (caption) {
      const key = `${p.id}|${text}`;
      const last = this.lastShown.get(key);
      if (last !== undefined && this.clock - last < 2.5) return;
      this.lastShown.set(key, this.clock);
    }
    const el = document.createElement('div');
    el.className = 'float';
    el.textContent = text;
    if (color) el.style.color = color;
    this.el.appendChild(el);
    this.floaters.push({ el, player: p, text, age: 0, life: 1.4, x: (Math.random() - 0.5) * 24, lift: 0, placed: false, sx: 0, sy: 0 });
  }

  update(dt: number, camera: THREE.Camera, players: readonly PlayerController[], width: number, height: number) {
    const seen = this.seen;
    seen.clear();
    if (this.enabled) {
      for (const p of players) {
        const vis = p.visual?.object;
        if (!vis || !vis.visible || !vis.parent || p.hidden || p.status === 'eliminated') continue;
        // Below the feet: in a front/arena view the players behind a runner are higher on the
        // screen, so a tag above the head would sit on top of their faces.
        _p.copy(vis.position);
        _p.y -= 0.05;
        const dist = _p.distanceTo(camera.position);
        _p.project(camera);
        if (_p.z > 1 || Math.abs(_p.x) > 1.2 || Math.abs(_p.y) > 1.2) continue;
        const t = this.tagFor(p);
        seen.add(p.id);
        const x = (_p.x * 0.5 + 0.5) * width;
        const y = (-_p.y * 0.5 + 0.5) * height;
        const k = Math.max(0.72, Math.min(1.1, 17 / dist));
        t.style.transform = `translate(${x.toFixed(1)}px, ${(y + 3).toFixed(1)}px) translate(-50%, 0) scale(${k.toFixed(2)})`;
        t.style.display = '';
        t.classList.toggle('far', dist > 30);
        t.classList.toggle('dim', p.status === 'finished' || !p.profile.connected);
      }
    }
    for (const [id, t] of this.tags) if (!seen.has(id)) t.style.display = 'none';

    this.clock += dt;
    if (!this.floaters.length) return;
    this.floaters = this.floaters.filter((f) => {
      f.age += dt;
      if (f.age >= f.life || !f.player.visual) {
        f.el.remove();
        return false;
      }
      _p.copy(f.player.visual.object.position);
      _p.y += 2.1;
      _p.project(camera);
      const k = f.age / f.life;
      const x = (_p.x * 0.5 + 0.5) * width + f.x;
      let y = (-_p.y * 0.5 + 0.5) * height - k * 70;
      if (!f.placed) {
        // First frame: look at the floaters already up and keep this one from piling on top.
        f.placed = true;
        const caption = !SCORE_TEXT.test(f.text);
        for (const o of this.floaters) {
          if (o === f || !o.placed || o.age > 1.2) continue;
          const near = Math.abs(o.sx - x) < 260 && Math.abs(o.sy - y) < 110 + o.lift;
          if (!near) continue;
          if (caption && o.text === f.text) {
            f.el.remove();
            return false;
          }
          f.lift = Math.max(f.lift, o.lift + 30);
        }
      }
      f.sx = x;
      f.sy = y;
      y -= f.lift;
      const s = k < 0.15 ? 0.5 + (k / 0.15) * 0.7 : 1.2 - Math.min(0.2, (k - 0.15) * 0.6);
      f.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%) scale(${s.toFixed(3)})`;
      f.el.style.opacity = String(k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1);
      return true;
    });
  }

  remove(id: string) {
    this.tags.get(id)?.remove();
    this.tags.delete(id);
  }
}
