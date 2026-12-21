import './style.css';
import { WS_PATH, type AvatarPreset, type EmoteId, type PhoneToServer, type PlayerProfile, type ServerToPhone } from '../../shared/protocol';
import { bindPad, pad } from './pad';
import { decodePhoto, SelfieEditor } from './selfie';
import * as view from './views';
import icon from './pip.svg';

document.head.append(Object.assign(document.createElement('link'), { rel: 'icon', href: icon }));

const root = document.querySelector<HTMLElement>('#app')!;
const toast = document.querySelector<HTMLElement>('#toast')!;
const camera = document.querySelector<HTMLInputElement>('#selfie')!;
const initial = new URL(location.href).searchParams.get('room')?.trim().toUpperCase() ?? '';
let room = /^[A-Z]{4}$/.test(initial) ? initial : '';
let name = '';
let token = '';
let joining = false;
let warning = '';
let you: PlayerProfile | undefined;
let presets: AvatarPreset[] = [];
let vip = false;
let accepted = false;
let offline = false;
let gone = false;
let show: view.Show = { t: 'show', phase: 'lobby' };
let status: view.Status | undefined;
let editing: SelfieEditor | undefined;
let pending: Awaited<ReturnType<typeof decodePhoto>> | undefined;
let uploading = false;
let seq = 0;
let cleanup: (() => void) | undefined;
let socket: WebSocket | undefined;
let wakeLock: WakeLockSentinel | undefined;
let retry = 0;
let reconnectTimer = 0;
let toastTimer = 0;
let lastResponse = 0;
let landscapeRequested = false;
let padFullscreen = false;

async function tryLandscape() {
  if (landscapeRequested || !/Android.*Chrome\//.test(navigator.userAgent) ||
      !document.documentElement.requestFullscreen || !screen.orientation?.lock) return;
  landscapeRequested = true;
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
      if (!landscapeRequested) {
        await document.exitFullscreen();
        return;
      }
      padFullscreen = true;
    }
    await screen.orientation.lock('landscape');
  } catch { /* Players can rotate manually if fullscreen or orientation lock is unavailable. */ }
}

function leaveLandscape() {
  if (!landscapeRequested) return;
  landscapeRequested = false;
  screen.orientation.unlock?.();
  if (padFullscreen && document.fullscreenElement === document.documentElement) {
    void document.exitFullscreen().catch(() => {});
  }
  padFullscreen = false;
}

function send(message: PhoneToServer) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function persist() {
  try {
    if (!token) localStorage.removeItem('game:' + room);
    else localStorage.setItem('game:' + room, JSON.stringify({ name, token, accepted }));
  } catch { /* Storage may be disabled in private browsing. */ }
}

function selectRoom(code: string) {
  room = code;
  const url = new URL(location.href);
  if (room) url.searchParams.set('room', room);
  else url.searchParams.delete('room');
  history.replaceState(null, '', url);
  try {
    const saved = JSON.parse(localStorage.getItem('game:' + room) || 'null');
    if (saved?.token) {
      ({ name, token, accepted } = saved);
      joining = true;
      connect();
    }
  } catch { /* Manual join is still available. */ }
}

function notify(text: string) {
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.hidden = true, 3000);
}

async function wake() {
  if (document.hidden || wakeLock || !you || !navigator.wakeLock) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.onrelease = () => { wakeLock = undefined; };
  } catch { /* Plain HTTP and power-saving modes can block this. */ }
}

function discardPhoto() {
  editing?.destroy();
  editing = undefined;
  if (pending && 'close' in pending) pending.close();
  pending = undefined;
}

function render() {
  const phase = show.phase;
  const playing = !!you && !offline && !gone && phase === 'playing' &&
    (!status || status.status === 'playing' || status.status === 'waiting');
  document.body.classList.toggle('playing', playing);
  root.style.setProperty('--player', you?.color ?? '#ffc547');
  if (playing && you) {
    if (!root.querySelector('.pad')) {
      cleanup?.();
      root.innerHTML = pad;
      cleanup = bindPad(root, input => send({ t: 'input', input, seq: ++seq }));
    }
    root.querySelector('.identity b')!.textContent = you.name;
    root.querySelector('.pad-round strong')!.textContent = show.round?.title || 'Christmas Games';
    root.querySelector('.pad-round small')!.textContent = status?.status === 'waiting' ? 'Get ready' : 'Playing';
    const team = root.querySelector<HTMLElement>('.team')!;
    team.hidden = !status?.team;
    team.textContent = status?.team?.name ?? '';
    team.style.borderColor = status?.team?.color || '';
    return;
  }
  cleanup?.();
  cleanup = undefined;
  if (offline || gone) root.innerHTML = view.hostGone(offline);
  else if (!you) root.innerHTML = view.join(room, name, joining, warning);
  else if (phase === 'lobby' && (editing || pending)) {
    // Keep the live editor (canvas, gesture state) across unrelated re-renders.
    if (pending) {
      root.innerHTML = view.editor();
      editing = new SelfieEditor(pending, root);
      pending = undefined;
    }
  } else if (phase === 'lobby') root.innerHTML = accepted ? view.lobby(you, vip) : view.character(you, presets, uploading);
  else if (phase === 'round-intro') root.innerHTML = view.intro(show.round);
  else if (phase === 'countdown') {
    root.innerHTML = '<div class="countdown"><h2>Get ready!</h2><b></b></div>';
    const until = show.endsAt ?? Date.now() + 3000;
    const update = () => {
      const seconds = Math.ceil((until - Date.now()) / 1000);
      root.querySelector('.countdown b')!.textContent = seconds > 0 && seconds <= 5 ? String(seconds) : 'Go!';
    };
    update();
    const timer = setInterval(update, 100);
    cleanup = () => clearInterval(timer);
  } else root.innerHTML = view.results(you, phase, status);
}

function reset(message: string) {
  leaveLandscape();
  token = '';
  persist();
  joining = offline = gone = accepted = uploading = false;
  you = status = undefined;
  show = { t: 'show', phase: 'lobby' };
  discardPhoto();
  warning = message;
  socket?.close();
  socket = undefined;
  clearTimeout(reconnectTimer);
  void wakeLock?.release();
  render();
}

function receive(msg: ServerToPhone) {
  switch (msg.t) {
    case 'error':
      if (you) return notify(msg.message);
      reset(msg.message);
      if (msg.code === 'room-not-found') { selectRoom(''); render(); }
      return;
    case 'welcome':
      you = msg.you;
      vip = msg.isVip;
      presets = msg.presets;
      name = you.name;
      token = msg.resumeToken;
      joining = gone = offline = uploading = false;
      retry = 0;
      persist();
      send({ t: 'ready', ready: accepted });
      void wake();
      break;
    case 'presets':
      presets = msg.presets;
      if (show.phase !== 'lobby' || accepted || you?.avatar.status !== 'none') return;
      break;
    case 'profile':
      you = msg.you;
      uploading = false;
      if (show.phase !== 'lobby') return;
      break;
    case 'host-gone': gone = true; break;
    case 'show':
      gone = false;
      if (msg.phase === 'lobby' || msg.phase === 'final-podium') leaveLandscape();
      if (msg.phase === 'round-intro' || msg.phase === 'lobby' || (msg.round && msg.round.id !== show.round?.id)) status = undefined;
      if (msg.phase !== 'lobby' && !accepted) {
        accepted = true;
        persist();
        discardPhoto();
      }
      show = msg;
      break;
    case 'status':
      status = msg;
      if (show.phase === 'lobby' || show.phase === 'round-intro' || show.phase === 'countdown') return;
      break;
    case 'haptic': navigator.vibrate?.(msg.pattern); return;
    case 'toast': return notify(msg.text);
    case 'pong': return;
  }
  render();
}

function connect() {
  clearTimeout(reconnectTimer);
  const url = new URL(WS_PATH, location.href);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set('role', 'player');
  const ws = new WebSocket(url);
  socket = ws;
  lastResponse = Date.now();
  ws.onopen = () => {
    if (ws === socket) send({ t: 'join', room, name, resumeToken: token || undefined });
  };
  ws.onmessage = event => {
    if (ws !== socket) return;
    lastResponse = Date.now();
    receive(JSON.parse(event.data));
  };
  ws.onclose = event => {
    if (ws !== socket) return;
    if (event.code === 4001 || event.code === 4003) return reset(event.reason);
    socket = undefined;
    offline = true;
    render();
    reconnectTimer = window.setTimeout(connect, Math.min(8000, 400 * 2 ** retry++));
  };
}

function checkConnection() {
  if (!you && !joining) return;
  if (socket && Date.now() - lastResponse > 14_000) {
    socket.close();
    offline = true;
    render();
    connect();
  } else if (socket?.readyState === WebSocket.OPEN) send({ t: 'ping', at: Date.now() });
  else if (!socket && !document.hidden) connect();
}

root.onsubmit = event => {
  event.preventDefault();
  if (joining) return;
  const data = new FormData(event.target as HTMLFormElement);
  warning = '';
  if (!room) selectRoom(String(data.get('room')).trim().toUpperCase());
  else {
    name = String(data.get('name')).trim();
    if (!name || [...name].length > 16) warning = 'Use 1–16 characters for your name.';
    else {
      joining = true;
      connect();
    }
  }
  render();
};

camera.onchange = async () => {
  const file = camera.files?.[0];
  camera.value = '';
  if (!file) return;
  try {
    const source = await decodePhoto(file);
    if (show.phase !== 'lobby') {
      if ('close' in source) source.close();
      return;
    }
    discardPhoto();
    pending = source;
    accepted = false;
    render();
  } catch { notify('Couldn’t open this photo. Try a different one.'); }
};

async function upload() {
  if (!you || !editing || uploading) return;
  let body: Blob;
  try { body = await editing.result(); } catch { return notify('Couldn’t crop this photo. Try again.'); }
  uploading = true;
  discardPhoto();
  render();
  try {
    const result = await fetch('/api/avatar', { method: 'POST', body, headers: {
      'content-type': 'image/jpeg', 'x-player-id': you.id, 'x-resume-token': token,
    } });
    if (!result.ok) throw new Error();
  } catch {
    uploading = false;
    notify('Upload failed. Try another photo.');
    render();
  }
}

// Fullscreen/orientation lock need a user activation; touch gets one on pointerup.
root.addEventListener('pointerup', () => { if (document.body.classList.contains('playing')) void tryLandscape(); });

root.onclick = event => {
  if (document.body.classList.contains('playing')) void tryLandscape();
  const button = (event.target as Element).closest('button');
  if (!button || button.dataset.key) return;
  navigator.vibrate?.(12);
  const { action, emote, preset } = button.dataset;
  if (emote) send({ t: 'emote', emote: emote as EmoteId });
  if (preset) send({ t: 'claim-preset', presetId: preset });
  switch (action) {
    case 'room': reset(''); selectRoom(''); render(); break;
    case 'camera': camera.click(); break;
    case 'upload': void upload(); break;
    case 'rotate': editing?.rotate(); break;
    case 'accept':
      accepted = true;
      persist();
      send({ t: 'ready', ready: true });
      render();
      break;
    case 'character':
      accepted = false;
      persist();
      send({ t: 'ready', ready: false });
      render();
      break;
    case 'start': send({ t: 'start-show' }); break;
  }
};

document.addEventListener('contextmenu', event => event.preventDefault());
document.addEventListener('gesturestart', event => event.preventDefault());
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { void wake(); checkConnection(); }
});
window.addEventListener('online', checkConnection);
window.addEventListener('pageshow', checkConnection);
setInterval(checkConnection, 5000);

document.querySelector('.snow')!.innerHTML = Array.from({ length: 46 }, (_, i) =>
  `<i style="left:${Math.random() * 100}%;animation-delay:-${Math.random() * 20}s;animation-duration:${8 + Math.random() * 13}s;--size:${2 + i % 4}px"></i>`).join('');
document.querySelector('.lights')!.innerHTML = Array.from({ length: 13 }, (_, i) =>
  `<i style="left:${i * 8 + 2}%;--angle:${(i - 6) * 4}deg"></i>`).join('');
if (room) selectRoom(room);
render();
