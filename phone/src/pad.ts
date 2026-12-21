import { INPUT_SEND_HZ, NEUTRAL_INPUT, type InputState } from '../../shared/protocol';
import { icon } from './icons';

const actions = ['jump', 'dive', 'grab'] as const;
type Action = typeof actions[number];
const DEAD_ZONE = .24;
const KEEPALIVE_MS = 150;
const SLOP = 12;

export const pad = `<section class="pad" aria-label="Game controller">
  <header class="pad-status">
    <div class="identity"><span aria-hidden="true"></span><b></b></div>
    <div class="pad-round"><strong></strong><small></small></div>
    <div class="pad-network">
      <div class="team" hidden></div>
      <span class="connection" role="img" aria-label="Connected" title="Connected"></span>
    </div>
  </header>
  <div class="pad-controls">
    <div class="movement">
      <div class="stick-hint" aria-hidden="true">${icon('move')}</div>
      <b>Move</b>
      <div class="stick" aria-hidden="true"><div>${icon('move')}</div></div>
    </div>
    <div class="actions">${actions.map(key => `<button type="button" data-key="${key}" class="${key}">
      <span class="action-face">${icon(key)}${key}${key === 'grab' ? '<small>Hold</small>' : ''}</span>
    </button>`).join('')}</div>
  </div>
  <div class="rotate-overlay" role="status" hidden>
    <div class="rotate-illustration" aria-hidden="true">
      <div class="rotate-phone"></div>
      <span>${icon('arrow')}</span>
    </div>
    <h2>Turn your phone sideways</h2>
    <p>Your controls will appear in landscape.</p>
  </div>
</section>`;

export function bindPad(root: HTMLElement, send: (input: InputState) => void) {
  const area = root.querySelector<HTMLElement>('.movement')!;
  const stick = area.querySelector<HTMLElement>('.stick')!;
  const thumb = stick.querySelector<HTMLElement>('div')!;
  const controls = root.querySelector<HTMLElement>('.pad-controls')!;
  const overlay = root.querySelector<HTMLElement>('.rotate-overlay')!;
  const portrait = matchMedia('(orientation: portrait)');
  const listeners = new AbortController();
  const { signal } = listeners;
  const buttons = actions.map(key => ({ key, element: controls.querySelector<HTMLButtonElement>(`[data-key=${key}]`)! }));
  const buttonPointers = new Map<number, Action | undefined>();
  let origin: { x: number; y: number; radius: number; id: number } | undefined;
  const input = { ...NEUTRAL_INPUT };
  let dirty = false;
  let last = 0;

  function flush() {
    send(portrait.matches ? NEUTRAL_INPUT : input);
    last = performance.now();
    dirty = false;
  }
  const timer = window.setInterval(() => {
    const held = input.moveX || input.moveY || input.jump || input.grab || input.dive;
    if (dirty || ((held || portrait.matches) && performance.now() - last >= KEEPALIVE_MS)) flush();
  }, Math.ceil(1000 / INPUT_SEND_HZ));

  function beginStick(event: PointerEvent) {
    const bounds = area.getBoundingClientRect();
    const { clientX: x, clientY: y, pointerId: id } = event;
    const half = stick.offsetWidth / 2;
    const cx = Math.min(Math.max(x, bounds.left + half + 4), bounds.right - half);
    const cy = Math.min(Math.max(y, bounds.top + half), bounds.bottom - half - 4);
    origin = { x: cx, y: cy, id, radius: stick.offsetWidth * .4 };
    stick.style.left = cx - bounds.left + 'px';
    stick.style.top = cy - bounds.top + 'px';
    area.classList.add('active');
    moveStick(event, origin);
  }

  function setMovement(x: number, y: number) {
    if (input.moveX === x && input.moveY === y) return;
    input.moveX = x;
    input.moveY = y;
    dirty = true;
  }

  function moveStick(event: PointerEvent, start: { x: number; y: number; radius: number }) {
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const distance = Math.hypot(dx, dy);
    const strength = Math.min(1, distance / start.radius);
    const magnitude = Math.max(0, (strength - DEAD_ZONE) / (1 - DEAD_ZONE));
    const x = dx / (distance || 1), y = dy / (distance || 1);
    setMovement(x * magnitude, -y * magnitude);
    thumb.style.transform = `translate(${strength * x * start.radius}px,${strength * y * start.radius}px)`;
  }

  function releaseStick() {
    origin = undefined;
    area.classList.remove('active');
    stick.removeAttribute('style');
    thumb.removeAttribute('style');
    setMovement(0, 0);
  }

  function updateButtons() {
    const held = new Set(buttonPointers.values());
    let changed = false;
    let pressed = false;
    for (const { key, element } of buttons) {
      const down = held.has(key);
      if (down === input[key]) continue;
      input[key] = down;
      element.classList.toggle('pressed', down);
      changed = true;
      pressed ||= down;
    }
    if (pressed) navigator.vibrate?.(14);
    return changed;
  }

  function aimButton(event: PointerEvent) {
    // Pointer capture keeps delivering moves in the gaps between buttons, so hit-test the
    // finger against the round buttons with some slop, and stick to the current button a bit longer.
    const { clientX: x, clientY: y, pointerId: id } = event;
    const current = buttonPointers.get(id);
    let best: Action | undefined;
    let bestGap = Infinity;
    for (const { key, element } of buttons) {
      const r = element.getBoundingClientRect();
      const gap = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2)) - r.width / 2;
      const reach = key === current ? SLOP * 2 : SLOP;
      if (gap <= reach && gap < bestGap) { best = key; bestGap = gap; }
    }
    if (buttonPointers.has(id) && current === best) return;
    buttonPointers.set(id, best);
    if (updateButtons()) flush();
  }

  controls.addEventListener('pointerdown', event => {
    if (portrait.matches || event.button !== 0) return;
    if (area.contains(event.target as Node)) {
      if (origin) return;
      beginStick(event);
    } else {
      aimButton(event);
    }
    controls.setPointerCapture(event.pointerId);
  }, { signal });
  controls.addEventListener('pointermove', event => {
    if (portrait.matches) return;
    if (origin?.id === event.pointerId) moveStick(event, origin);
    else if (buttonPointers.has(event.pointerId)) aimButton(event);
  }, { signal });
  function releasePointer(event: PointerEvent) {
    if (origin?.id === event.pointerId) releaseStick();
    if (buttonPointers.delete(event.pointerId) && updateButtons()) flush();
  }
  controls.addEventListener('pointerup', releasePointer, { signal });
  controls.addEventListener('pointercancel', releasePointer, { signal });
  controls.addEventListener('lostpointercapture', releasePointer, { signal });

  function reset() {
    releaseStick();
    buttonPointers.clear();
    updateButtons();
    flush();
  }
  function orient() {
    controls.hidden = portrait.matches;
    overlay.hidden = !portrait.matches;
    reset();
  }
  orient();
  portrait.addEventListener('change', orient, { signal });
  window.addEventListener('blur', reset, { signal });
  window.addEventListener('resize', reset, { signal });
  document.addEventListener('visibilitychange', reset, { signal });
  return () => {
    clearInterval(timer);
    listeners.abort();
    reset();
  };
}
