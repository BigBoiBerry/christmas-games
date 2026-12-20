// Name tags and floating texts: HTML elements positioned over the canvas (no draw calls).
import * as THREE from 'three';
import type { PlayerController } from '../player/controller';

interface Floater {
  el: HTMLElement;
  player: PlayerController;
  age: number;
  life: number;
  x: number;
}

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

  floatText(p: PlayerController, text: string, color?: string) {
    const el = document.createElement('div');
    el.className = 'float';
    el.textContent = text;
    if (color) el.style.color = color;
    this.el.appendChild(el);
    this.floaters.push({ el, player: p, age: 0, life: 1.4, x: (Math.random() - 0.5) * 30 });
  }

  update(dt: number, camera: THREE.Camera, players: readonly PlayerController[], width: number, height: number) {
    const seen = this.seen;
    seen.clear();
    if (this.enabled) {
      for (const p of players) {
        const vis = p.visual?.object;
        if (!vis || !vis.visible || !vis.parent || p.hidden) continue;
        _p.copy(vis.position);
        _p.y += 1.85;
        const dist = _p.distanceTo(camera.position);
        _p.project(camera);
        if (_p.z > 1 || Math.abs(_p.x) > 1.2 || Math.abs(_p.y) > 1.2) continue;
        const t = this.tagFor(p);
        seen.add(p.id);
        const x = (_p.x * 0.5 + 0.5) * width;
        const y = (-_p.y * 0.5 + 0.5) * height;
        t.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
        t.style.display = '';
        t.classList.toggle('far', dist > 26);
        t.classList.toggle('dim', p.status === 'finished' || p.status === 'eliminated' || !p.profile.connected);
      }
    }
    for (const [id, t] of this.tags) if (!seen.has(id)) t.style.display = 'none';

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
      const y = (-_p.y * 0.5 + 0.5) * height - k * 70;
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
