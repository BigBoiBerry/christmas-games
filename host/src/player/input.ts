// Input sources: network phones, keyboard players, bots (see bot.ts).
import * as THREE from 'three';
import { NEUTRAL_INPUT, type InputState } from '../../../shared/protocol';

export interface InputSource {
  readonly kind: 'net' | 'keyboard' | 'bot';
  /** Latest input (fixed-step rate). */
  read(): InputState;
  /** World-space move intent (bots). When null, the controller maps the stick through the camera. */
  readonly worldMove?: THREE.Vector2 | null;
}

// ---- network phones ---------------------------------------------------------
export class NetInput implements InputSource {
  readonly kind = 'net' as const;
  private state: InputState = { ...NEUTRAL_INPUT };
  private seq = -1;
  /** Presses latched until the next read, so a tap shorter than one physics step isn't lost. */
  private latch = { jump: false, dive: false, grab: false };
  connected = true;

  push(seq: number, input: InputState) {
    // One TCP stream per phone, so messages arrive in order; phones restart seq on reconnect.
    this.seq = seq;
    let x = Number(input.moveX) || 0;
    let y = Number(input.moveY) || 0;
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    const prev = this.state;
    this.state = { moveX: x, moveY: y, jump: !!input.jump, dive: !!input.dive, grab: !!input.grab };
    if (this.state.jump && !prev.jump) this.latch.jump = true;
    if (this.state.dive && !prev.dive) this.latch.dive = true;
    if (this.state.grab && !prev.grab) this.latch.grab = true;
  }

  reset() {
    this.state = { ...NEUTRAL_INPUT };
    this.latch = { jump: false, dive: false, grab: false };
    this.seq = -1;
  }

  read(): InputState {
    if (!this.connected) return NEUTRAL_INPUT;
    const s = this.state;
    const l = this.latch;
    if (!l.jump && !l.dive && !l.grab) return s;
    const out = { ...s, jump: s.jump || l.jump, dive: s.dive || l.dive, grab: s.grab || l.grab };
    l.jump = l.dive = l.grab = false;
    return out;
  }
}

// ---- keyboard ---------------------------------------------------------------
const pressed = new Set<string>();
let listening = false;
const keyListeners = new Set<(code: string) => void>();

export function initKeyboard() {
  if (listening) return;
  listening = true;
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    pressed.add(e.code);
    for (const l of keyListeners) l(e.code);
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  });
  window.addEventListener('keyup', (e) => pressed.delete(e.code));
  window.addEventListener('blur', () => pressed.clear());
}

export function onKeyDown(fn: (code: string) => void): () => void {
  keyListeners.add(fn);
  return () => keyListeners.delete(fn);
}

export interface KeyMap {
  up: string[];
  down: string[];
  left: string[];
  right: string[];
  jump: string[];
  dive: string[];
  grab: string[];
}

export const KEYMAP_P1: KeyMap = {
  up: ['KeyW'],
  down: ['KeyS'],
  left: ['KeyA'],
  right: ['KeyD'],
  jump: ['Space'],
  dive: ['ShiftLeft'],
  grab: ['KeyE'],
};

export const KEYMAP_P2: KeyMap = {
  up: ['ArrowUp'],
  down: ['ArrowDown'],
  left: ['ArrowLeft'],
  right: ['ArrowRight'],
  jump: ['Enter', 'NumpadEnter'],
  dive: ['ShiftRight'],
  grab: ['ControlRight'],
};

const any = (codes: string[]) => codes.some((c) => pressed.has(c));

export function keymapActive(map: KeyMap): boolean {
  return any(map.up) || any(map.down) || any(map.left) || any(map.right) || any(map.jump);
}

export class KeyboardInput implements InputSource {
  readonly kind = 'keyboard' as const;
  constructor(readonly map: KeyMap) {}
  read(): InputState {
    const m = this.map;
    let x = (any(m.right) ? 1 : 0) - (any(m.left) ? 1 : 0);
    let y = (any(m.up) ? 1 : 0) - (any(m.down) ? 1 : 0);
    if (x && y) {
      x *= Math.SQRT1_2;
      y *= Math.SQRT1_2;
    }
    return { moveX: x, moveY: y, jump: any(m.jump), dive: any(m.dive), grab: any(m.grab) };
  }
}

/** Input source that never moves (podium, cut-scenes, frozen players). */
export const NULL_INPUT: InputSource = { kind: 'bot', read: () => NEUTRAL_INPUT, worldMove: null };
