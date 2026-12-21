// Everyone in the show: network phones, keyboard players and test bots, each with a persistent
// PlayerController + character visual.
import * as THREE from 'three';
import { MAX_PLAYERS, PLAYER_COLORS, type AvatarPreset, type PlayerProfile } from '../../../shared/protocol';
import { createCharacterVisual } from '../character';
import { PlayerController } from '../player/controller';
import { BotBrain } from '../player/bot';
import { KEYMAP_P1, KEYMAP_P2, KeyboardInput, NetInput } from '../player/input';
import { deriveRng } from '../engine/rng';

const FILLER_ID = 'bot-filler';
const BOT_NAMES = ['Tinsel', 'Sprout', 'Nutmeg', 'Pudding', 'Jingles', 'Biscuit', 'Clove', 'Sprocket', 'Mistle', 'Pepper', 'Juniper', 'Fudge'];

// The generator supplies a usable selfie cutout even on a failed model call.
// Keep the failure visible in the UI, and give the visual the available texture.
function visualAvatar({ avatar }: PlayerProfile) {
  return avatar.status === 'failed' && avatar.faceUrl ? { ...avatar, status: 'none' as const } : avatar;
}

export type LocalKind = 'keyboard' | 'bot' | null;

export class Roster {
  readonly players: PlayerController[] = [];
  readonly netInputs = new Map<string, NetInput>();
  readonly ready = new Set<string>();
  private presets: AvatarPreset[] = [];
  onAdded: ((p: PlayerController) => void) | null = null;
  onRemoved: ((p: PlayerController) => void) | null = null;
  onChanged: (() => void) | null = null;
  onVisual: ((p: PlayerController) => void) | null = null;
  private local = new Map<string, LocalKind>();
  private joinOrder = 0;
  private joined = new Map<string, number>();

  constructor(
    private scene: THREE.Scene,
    private quality: 'low' | 'high',
    private seed: number,
  ) {}

  get(id: string) {
    return this.players.find((p) => p.id === id);
  }

  localKind(p: PlayerController): LocalKind {
    return this.local.get(p.id) ?? null;
  }

  /** First connected phone player (server rule: first to join is VIP). */
  get vipId(): string | null {
    let best: PlayerController | null = null;
    for (const p of this.players) {
      if (this.local.has(p.id) || !p.profile.connected) continue;
      if (!best || (this.joined.get(p.id) ?? 0) < (this.joined.get(best.id) ?? 0)) best = p;
    }
    return best?.id ?? null;
  }

  private add(p: PlayerController, kind: LocalKind) {
    this.players.push(p);
    if (kind) this.local.set(p.id, kind);
    this.joined.set(p.id, this.joinOrder++);
    const initial = p.profile;
    createCharacterVisual({ profile: { ...initial, avatar: visualAvatar(initial) }, quality: this.quality })
      .then((v) => {
        if (!this.players.includes(p)) {
          v.dispose();
          return;
        }
        p.visual = v;
        if (initial.avatar.faceUrl !== p.profile.avatar.faceUrl || initial.avatar.headModelUrl !== p.profile.avatar.headModelUrl) {
          v.setAvatar(visualAvatar(p.profile)).catch(e => console.warn('setAvatar failed', e));
        }
        v.object.name = `player:${p.id}`;
        // If the player is already in a world, show it now.
        if (p.attached) this.scene.add(v.object);
        p.setDeco({});
        this.onVisual?.(p);
      })
      .catch((e) => console.error('character visual failed', e));
    this.onAdded?.(p);
    this.onChanged?.();
  }

  remove(id: string) {
    const p = this.get(id);
    if (!p) return;
    this.players.splice(this.players.indexOf(p), 1);
    this.local.delete(id);
    this.netInputs.delete(id);
    this.ready.delete(id);
    this.onRemoved?.(p);
    p.visual?.object.removeFromParent();
    p.visual?.dispose();
    p.visual = null;
    this.onChanged?.();
  }

  // ---- network players ------------------------------------------------------------
  upsertNet(profile: PlayerProfile) {
    const existing = this.get(profile.id);
    if (existing) {
      const prev = existing.profile;
      existing.profile = profile;
      const inp = this.netInputs.get(profile.id);
      if (inp) {
        inp.connected = profile.connected;
        if (!profile.connected) inp.reset();
      }
      const a = profile.avatar;
      const b = prev.avatar;
      if (existing.visual && (a.faceUrl !== b.faceUrl || a.headModelUrl !== b.headModelUrl || a.status !== b.status)) {
        existing.visual.setAvatar(visualAvatar(profile)).catch((e) => console.warn('setAvatar failed', e));
      }
      this.onChanged?.();
      return existing;
    }
    const inp = new NetInput();
    inp.connected = profile.connected;
    this.netInputs.set(profile.id, inp);
    const p = new PlayerController(profile, inp, false);
    this.add(p, null);
    return p;
  }

  // ---- local players --------------------------------------------------------------------
  private freeColor(): { color: string; index: number } {
    const used = new Set(this.players.filter(p => p.profile.connected).map((p) => p.profile.colorIndex));
    for (let i = PLAYER_COLORS.length - 1; i >= 0; i--) if (!used.has(i)) return { color: PLAYER_COLORS[i], index: i };
    const i = this.players.length % PLAYER_COLORS.length;
    return { color: PLAYER_COLORS[i], index: i };
  }

  addKeyboard(slot: 1 | 2): PlayerController {
    const id = `kb${slot}`;
    const ex = this.get(id);
    if (ex) return ex;
    const c = this.freeColor();
    const profile: PlayerProfile = {
      id,
      name: `Player ${slot}`,
      color: c.color,
      colorIndex: c.index,
      avatar: { status: 'none' },
      connected: true,
    };
    const p = new PlayerController(profile, new KeyboardInput(slot === 1 ? KEYMAP_P1 : KEYMAP_P2), false);
    this.add(p, 'keyboard');
    return p;
  }

  private nextBotPreset() {
    return this.presets.find(({ claimedBy, avatar }) =>
      !claimedBy && avatar.status === 'ready' && avatar.faceUrl &&
      !this.players.some(p => p.profile.avatar.faceUrl === avatar.faceUrl));
  }

  setPresets(presets: AvatarPreset[]) {
    this.presets = presets;
    let changed = false;
    for (const p of this.players) {
      if (!p.isBot) continue;
      const face = p.profile.avatar.faceUrl;
      // A phone may have claimed the bot's borrowed face since the last snapshot.
      if (face && presets.some(preset => !preset.claimedBy && preset.avatar.faceUrl === face)) continue;
      const preset = this.nextBotPreset();
      if (!preset && !face) continue;
      // Replace the profile so an in-flight createCharacterVisual can detect the change too.
      p.profile = { ...p.profile, avatar: preset ? { ...preset.avatar } : { status: 'none' } };
      p.visual?.setAvatar(p.profile.avatar).catch(e => console.warn('setAvatar failed', e));
      changed = true;
    }
    if (changed) this.onChanged?.();
  }

  private addBot(k: number, filler = false) {
    const c = this.freeColor();
    const preset = this.nextBotPreset();
    const profile: PlayerProfile = {
      id: filler ? FILLER_ID : `bot-${k + 1}`,
      name: BOT_NAMES[k % BOT_NAMES.length] + (filler ? ' (Bot)' : ''),
      color: c.color,
      colorIndex: c.index,
      avatar: preset ? { ...preset.avatar } : { status: 'none' },
      connected: true,
    };
    const p = new PlayerController(profile, new BotBrain(deriveRng(this.seed, `bot${k}`)), true);
    this.add(p, 'bot');
    return p;
  }

  addBots(n: number) {
    const existing = this.players.filter(p => p.isBot).length;
    for (let i = 0; i < n && this.players.length < MAX_PLAYERS; i++) this.addBot(existing + i);
  }

  /** Reserve the full field for real entrants, including late joins and returning phones. */
  entrants() {
    return this.players.filter(p => p.id !== FILLER_ID && p.profile.connected).slice(0, MAX_PLAYERS);
  }

  /** Only at round boundaries. Keep the same bot (and its points) while needed. */
  balance(ids: string[]) {
    if (ids.length % 2 === 0) {
      this.remove(FILLER_ID);
      return ids;
    }
    const filler = this.get(FILLER_ID) ?? this.addBot(this.players.filter(p => p.isBot).length, true);
    return [...ids, filler.id];
  }
}
