import { INPUT_SEND_HZ, NEUTRAL_INPUT, type InputState } from '../../shared/protocol';
import { icon } from './icons';

type Action = 'jump' | 'grab' | 'dive';
const actions: Action[] = ['jump', 'dive', 'grab'];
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
  const stick = root.querySelector<HTMLElement>('.stick')!;
  const thumb = stick.querySelector<HTMLElement>('div')!;
  const controls = root.querySelector<HTMLElement>('.pad-controls')!;
  const overlay = root.querySelector<HTMLElement>('.rotate-overlay')!;
  const portrait = matchMedia('(orientation: portrait)');
  let origin: { x: number; y: number; radius: number; id: number } | undefined;
  const input = { ...NEUTRAL_INPUT };
  let dirty = false;
  let last = 0;
  function flush() {
    send(input);
    last = performance.now();
    dirty = false;
  }
  const timer = window.setInterval(() => {
    const held = input.moveX || input.moveY || input.jump || input.grab || input.dive;
    if (dirty || ((held || portrait.matches) && performance.now() - last >= 150)) flush();
  }, Math.ceil(1000 / INPUT_SEND_HZ));

  area.onpointerdown = event => {
    if (portrait.matches || origin || event.button !== 0) return;
    area.setPointerCapture(event.pointerId);
    const bounds = area.getBoundingClientRect();
    const x = event.clientX, y = event.clientY;
    origin = { x, y, id: event.pointerId, radius: stick.offsetWidth * .39 };
    stick.style.left = x - bounds.left + 'px';
    stick.style.top = y - bounds.top + 'px';
    area.classList.add('active');
  };
  area.onpointermove = event => {
    if (event.pointerId !== origin?.id) return;
    const dx = event.clientX - origin.x;
    const dy = event.clientY - origin.y;
    const distance = Math.hypot(dx, dy);
    const strength = Math.min(1, distance / origin.radius);
    const magnitude = Math.max(0, (strength - .12) / .88);
    const x = dx / (distance || 1), y = dy / (distance || 1);
    input.moveX = x * magnitude;
    input.moveY = -y * magnitude;
    thumb.style.transform = `translate(${strength * x * origin.radius}px,${strength * y * origin.radius}px)`;
    dirty = true;
  };
  function releaseStick() {
    origin = undefined;
    area.classList.remove('active');
    stick.removeAttribute('style');
    thumb.removeAttribute('style');
    input.moveX = input.moveY = 0;
    dirty = true;
  }
  area.onlostpointercapture = event => {
    if (event.pointerId === origin?.id) releaseStick();
  };
  const buttons = actions.map(key => {
    const button = root.querySelector<HTMLButtonElement>(`.${key}`)!;
    const pointers = new Set<number>();
    button.onpointerdown = event => {
      if (portrait.matches || event.button !== 0) return;
      button.setPointerCapture(event.pointerId);
      pointers.add(event.pointerId);
      if (input[key]) return;
      input[key] = true;
      flush();
      navigator.vibrate?.(14);
      button.classList.add('pressed');
    };
    const release = () => {
      pointers.clear();
      input[key] = false;
      button.classList.remove('pressed');
    };
    button.onlostpointercapture = event => {
      if (!pointers.delete(event.pointerId) || pointers.size) return;
      release();
      flush();
    };
    return release;
  });
  function reset() {
    releaseStick();
    buttons.forEach(release => release());
    flush();
  }
  function orient() {
    controls.hidden = portrait.matches;
    overlay.hidden = !portrait.matches;
    reset();
  }
  orient();
  portrait.addEventListener('change', orient);
  window.addEventListener('blur', reset);
  window.addEventListener('resize', reset);
  document.addEventListener('visibilitychange', reset);
  return () => {
    clearInterval(timer);
    reset();
    portrait.removeEventListener('change', orient);
    window.removeEventListener('blur', reset);
    window.removeEventListener('resize', reset);
    document.removeEventListener('visibilitychange', reset);
  };
}
