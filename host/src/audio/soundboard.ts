// Dev-only soundboard for the AudioKit. Served by Vite at /host/src/audio/soundboard.html.
// Exercises every SfxName, every MusicTrack, the master volume control and the announcer banks.
import { createAudioKit, MUSIC_TRACK_IDS, MUSIC_TRACK_INFO, MUSIC_TRACKS, SFX_MAP, SFX_NAMES, sfxFileUrls, validateTrackDefs } from './index';
import { decodeTrack, renderTrackPreview } from './music';
import type { SfxDef } from './index';
import type { AudioKitHandle } from './index';
import type { MusicTrack, SfxName } from './types';
import {
  ANNOUNCER_CATEGORIES,
  ANNOUNCER_LINES,
  formatAnnouncerLine,
  pickLine,
  resetAnnouncerHistory,
} from '../../../shared/content/announcer';
import type { AnnouncerCategory } from '../../../shared/content/announcer';

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
};

const kit: AudioKitHandle = createAudioKit({ masterVolume: 0.8 });

const statusEl = $('status');
const masterEl = $<HTMLInputElement>('master');
const masterOut = $<HTMLOutputElement>('master-out');
const sfxGrid = $('sfx-grid');
const trackGrid = $('track-grid');
const trackNow = $('track-now');
const annSelect = $<HTMLSelectElement>('ann-category');
const annCaption = $('ann-caption');
const verifyOut = $('verify-out');

// ------------------------------------------------------------------ status

function refreshStatus(): void {
  const state = kit.debug.contextState;
  const active = kit.debug.activeTrack;
  const desired = kit.debug.desiredTrack;
  let text: string;
  let cls: string;
  if (state === 'running') {
    text = `Audio running · ${kit.debug.loadedSfxFiles}/${kit.debug.totalSfxFiles} SFX loaded`;
    cls = 'running';
  } else if (state === 'unsupported') {
    text = 'Web Audio unsupported in this browser';
    cls = 'locked';
  } else {
    text = `Audio ${state === 'uninitialized' ? 'locked' : state} — click Unlock audio`;
    cls = 'locked';
  }
  statusEl.textContent = text;
  statusEl.className = `pill ${cls}`;
  if (state === 'running') {
    trackNow.textContent = desired && desired !== active
      ? `Loading ${MUSIC_TRACKS[desired]?.title ?? desired}…`
      : active
        ? `Now playing: ${active} — ${MUSIC_TRACKS[active].title}`
        : 'No music playing.';
  }
  for (const btn of trackGrid.querySelectorAll<HTMLButtonElement>('.track-btn')) {
    btn.classList.toggle('active', btn.dataset.track === active);
  }
}

async function ensureUnlocked(): Promise<boolean> {
  await kit.unlock();
  refreshStatus();
  return kit.debug.contextState === 'running';
}

$('unlock').addEventListener('click', () => {
  void ensureUnlocked().then((ok) => {
    if (ok) flashButton($('unlock'));
  });
});

// ------------------------------------------------------------------ sfx buttons

function flashButton(btn: HTMLElement): void {
  btn.classList.add('flash');
  window.setTimeout(() => btn.classList.remove('flash'), 180);
}

$('sfx-count').textContent = `${SFX_NAMES.length} sounds · ${sfxFileUrls().length} files`;

const sfxButtons = new Map<SfxName, HTMLButtonElement>();
for (const name of SFX_NAMES) {
  const def = SFX_MAP[name];
  if (!def) continue;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'sfx-btn';
  btn.dataset.sfx = name;
  btn.title = `Play "${name}"`;
  const top = document.createElement('div');
  top.className = 'top';
  const label = document.createElement('span');
  label.className = 'label';
  label.textContent = def.label;
  const code = document.createElement('code');
  code.textContent = name;
  top.append(label, code);
  const desc = document.createElement('span');
  desc.className = 'desc';
  desc.textContent = def.description;
  const meta = document.createElement('span');
  meta.className = 'meta';
  meta.textContent = `${def.category} · ${def.variants.length} file${def.variants.length === 1 ? '' : 's'} · vol ${Math.round(def.volume * 100)}%`;
  btn.append(top, desc, meta);
  btn.addEventListener('click', () => {
    void ensureUnlocked().then(async (ok) => {
      if (!ok) return;
      await kit.debug.preloadAll();
      kit.play(name);
      flashButton(btn);
      refreshStatus();
    });
  });
  sfxButtons.set(name, btn);
  sfxGrid.append(btn);
}

// ------------------------------------------------------------------ music buttons

const trackButtons = new Map<MusicTrack, HTMLButtonElement>();
for (const info of MUSIC_TRACK_INFO) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'track-btn';
  btn.dataset.track = info.id;
  btn.title = `Play "${info.id}"`;
  const top = document.createElement('div');
  top.className = 'top';
  const title = document.createElement('span');
  title.className = 'title';
  title.textContent = info.title;
  const mood = document.createElement('span');
  mood.className = 'mood';
  mood.textContent = info.mood;
  top.append(title, mood);
  const melody = document.createElement('span');
  melody.className = 'melody';
  melody.textContent = info.melody;
  const desc = document.createElement('span');
  desc.className = 'desc';
  desc.textContent = info.description;
  const meta = document.createElement('span');
  meta.className = 'meta';
  meta.textContent = `${info.id.toUpperCase()} · ${info.bpm} bpm · ${info.meter} · ${info.loopSeconds.toFixed(1)} s`;
  btn.append(top, melody, desc, meta);
  btn.addEventListener('click', () => {
    void ensureUnlocked().then(async (ok) => {
      if (!ok) return;
      await kit.debug.preloadAll();
      kit.music(info.id);
      flashButton(btn);
      refreshStatus();
    });
  });
  trackButtons.set(info.id, btn);
  trackGrid.append(btn);
}

$('stop-music').addEventListener('click', () => {
  kit.music(null);
  refreshStatus();
});

// ------------------------------------------------------------------ master volume

function syncMasterLabel(): void {
  const v = Number(masterEl.value);
  masterOut.textContent = `${v}%`;
  masterOut.value = `${v}%`;
}

masterEl.addEventListener('input', () => {
  const v = Number(masterEl.value) / 100;
  kit.setMasterVolume(v);
  syncMasterLabel();
});
syncMasterLabel();

// ------------------------------------------------------------------ announcer preview

const SAMPLE_NAMES = ['Nicholas', 'Ada', 'Santa', 'Rudolph', 'Frosty', 'Mrs. Claus', 'Elfie', 'Comet'];
let annCounter = 0;
for (const cat of ANNOUNCER_CATEGORIES) {
  const opt = document.createElement('option');
  opt.value = cat;
  opt.textContent = `${cat} (${ANNOUNCER_LINES[cat].length})`;
  annSelect.append(opt);
}

function nextAnnouncerLine(): void {
  const cat = annSelect.value as AnnouncerCategory;
  const name = SAMPLE_NAMES[annCounter % SAMPLE_NAMES.length];
  annCounter++;
  const place = annCounter % 3 === 0 ? '1st place' : `${annCounter}${annCounter === 2 ? 'nd' : annCounter === 3 ? 'rd' : 'th'} place`;
  annCaption.textContent = pickLine(cat, { name, place });
}

annSelect.addEventListener('change', nextAnnouncerLine);
$('ann-next').addEventListener('click', nextAnnouncerLine);
$('ann-reset').addEventListener('click', () => {
  resetAnnouncerHistory();
  nextAnnouncerLine();
});
annSelect.value = 'lobby-waiting';
nextAnnouncerLine();

// ------------------------------------------------------------------ verify in-browser

export interface VerifyFileResult {
  url: string;
  name: string;
  ok: boolean;
  detail: string;
}

export interface VerifyResult {
  ok: boolean;
  files: VerifyFileResult[];
  sfxMissing: SfxName[];
  musicErrors: string[];
  announcerErrors: string[];
  summary: string;
}

async function verifyAssets(): Promise<VerifyResult> {
  const files: VerifyFileResult[] = [];
  const sfxMissing: SfxName[] = [];
  const musicErrors: string[] = [];
  const announcerErrors: string[] = [];

  // 1. Every SfxName must be mapped to at least one variant.
  for (const name of SFX_NAMES) {
    const def = SFX_MAP[name];
    if (!def || !def.variants || def.variants.length === 0) sfxMissing.push(name);
  }

  // 2. Fetch + decode every mapped file.
  let ctx: AudioContext | null = null;
  try {
    const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    if (Ctor) ctx = new Ctor();
  } catch {
    ctx = null;
  }
  if (!ctx) {
    announcerErrors.push('AudioContext unavailable; cannot decode files in-browser.');
  }
  const nameForUrl = new Map<string, string>();
  for (const name of SFX_NAMES) {
    for (const url of SFX_MAP[name]?.variants ?? []) if (!nameForUrl.has(url)) nameForUrl.set(url, name);
  }
  const urls = sfxFileUrls();
  if (ctx) {
    await Promise.all(
      urls.map(async (url) => {
        const name = nameForUrl.get(url) ?? '?';
        try {
          const res = await fetch(url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = await res.arrayBuffer();
          const byteLength = data.byteLength;
          if (byteLength === 0) throw new Error('empty file');
          // decodeAudioData detaches `data`, so keep the byte count captured above.
          const decoded = await ctx!.decodeAudioData(data);
          if (!(decoded.duration > 0)) throw new Error('decoded duration is 0');
          files.push({
            url,
            name,
            ok: true,
            detail: `${decoded.duration.toFixed(2)} s · ${decoded.sampleRate} Hz · ${decoded.numberOfChannels} ch · ${byteLength} bytes`,
          });
        } catch (err) {
          files.push({ url, name, ok: false, detail: err instanceof Error ? err.message : String(err) });
        }
      }),
    );
    // Decode sequentially so verification never needs the whole score in memory.
    for (const id of MUSIC_TRACK_IDS) {
      try {
        const buffer = await decodeTrack(ctx, id);
        if (buffer.numberOfChannels !== 2 || Math.abs(buffer.duration - MUSIC_TRACKS[id].loopSeconds) > .01) {
          musicErrors.push(`${id}: unexpected channel count or loop duration`);
        }
        for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
          const pcm = buffer.getChannelData(ch);
          let peak = 0;
          for (const value of pcm) peak = Math.max(peak, Math.abs(value));
          if (!(peak > .05 && peak < 1)) musicErrors.push(`${id}: invalid peak ${peak}`);
          if (Math.abs(pcm[0] - pcm[pcm.length - 1]) > .05) musicErrors.push(`${id}: discontinuity at loop point`);
        }
      } catch (error) {
        musicErrors.push(`${id}: ${String(error)}`);
      }
    }
    await ctx.close().catch(() => {});
  }
  musicErrors.push(...validateTrackDefs());

  // The two coastal rounds ship with five intros each.
  for (const cat of ANNOUNCER_CATEGORIES) {
    const bank = ANNOUNCER_LINES[cat];
    const minimum = cat === 'round-intro-lighthouse-skerries' || cat === 'round-intro-blindleia' ? 5 : 8;
    if (!bank || bank.length < minimum) announcerErrors.push(`${cat}: expected >= ${minimum} lines, got ${bank?.length ?? 0}`);
    for (const line of bank ?? []) {
      const formatted = formatAnnouncerLine(line, {});
      if (/\{[^}]*\}/.test(formatted)) announcerErrors.push(`${cat}: unresolved placeholder in ${JSON.stringify(line)}`);
      if (formatted.length > 105) announcerErrors.push(`${cat}: line too long (${formatted.length}): ${JSON.stringify(line)}`);
    }
  }

  const ok = files.every((f) => f.ok) && files.length === urls.length && sfxMissing.length === 0 && musicErrors.length === 0 && announcerErrors.length === 0;
  const summary = ok
    ? `All ${files.length} SFX files fetched and decoded; ${MUSIC_TRACK_IDS.length} music tracks valid; ${ANNOUNCER_CATEGORIES.length} announcer categories valid.`
    : `Failed: ${files.filter((f) => !f.ok).length} file(s), ${sfxMissing.length} unmapped sfx, ${musicErrors.length} music error(s), ${announcerErrors.length} announcer error(s).`;
  return { ok, files, sfxMissing, musicErrors, announcerErrors, summary };
}

function renderVerify(res: VerifyResult): void {
  verifyOut.replaceChildren();
  const head = document.createElement('div');
  head.className = res.ok ? 'good' : 'bad';
  head.textContent = `${res.ok ? '✅' : '❌'} ${res.summary}`;
  verifyOut.append(head);
  const list = document.createElement('ul');
  for (const f of res.files) {
    const li = document.createElement('li');
    li.className = f.ok ? 'good' : 'bad';
    li.textContent = `${f.ok ? '✓' : '✗'} ${f.name}: ${f.url.split('/').pop() ?? f.url} — ${f.detail}`;
    list.append(li);
  }
  for (const m of [...res.musicErrors, ...res.announcerErrors, ...res.sfxMissing.map((s) => `missing sfx mapping: ${s}`)]) {
    const li = document.createElement('li');
    li.className = 'bad';
    li.textContent = `✗ ${m}`;
    list.append(li);
  }
  verifyOut.append(list);
}

$('verify').addEventListener('click', () => {
  verifyOut.textContent = 'Verifying…';
  void verifyAssets().then(renderVerify);
});

// ------------------------------------------------------------------ hooks for automated checks

const w = window as unknown as {
  __soundboard?: {
    kit: AudioKitHandle;
    verifyAssets: () => Promise<VerifyResult>;
    sfxNames: readonly SfxName[];
    trackIds: readonly MusicTrack[];
    categories: readonly AnnouncerCategory[];
    lastAnnouncerLine: () => string;
    clickSfx: (name: SfxName) => void;
    clickTrack: (id: MusicTrack) => void;
    stopMusic: () => void;
    setMaster: (v: number) => void;
    renderTrackPreview: typeof renderTrackPreview;
    sfxMap: Record<SfxName, SfxDef>;
  };
};

w.__soundboard = {
  kit,
  verifyAssets,
  sfxNames: SFX_NAMES,
  trackIds: MUSIC_TRACK_IDS,
  categories: ANNOUNCER_CATEGORIES,
  lastAnnouncerLine: () => annCaption.textContent ?? '',
  clickSfx: (name) => sfxButtons.get(name)?.click(),
  clickTrack: (id) => trackButtons.get(id)?.click(),
  stopMusic: () => $('stop-music').click(),
  setMaster: (v) => {
    masterEl.value = String(Math.round(v * 100));
    masterEl.dispatchEvent(new Event('input', { bubbles: true }));
  },
  renderTrackPreview,
  sfxMap: SFX_MAP,
};

// Keep the status pill live (context resume can resolve asynchronously).
window.setInterval(refreshStatus, 250);
refreshStatus();
