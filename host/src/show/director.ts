// Show state machine: lobby → round-intro → countdown → playing → round-results → standings → …
// → final-podium → (play again) lobby. All timing runs on the simulation clock.
import * as THREE from 'three';
import type { EmoteId, RoundInfo, ServerToHost, ServerToPhone, ShowPhase, TeamInfo } from '../../../shared/protocol';
import type { ArtKit } from '../art/types';
import type { AudioKit, MusicTrack } from '../audio/types';
import type { RoundDefinition, Team } from '../rounds/types';
import type { CameraDirector } from '../engine/camera';
import type { HostNet, NetState } from '../engine/net';
import type { Params } from '../engine/params';
import { RoundRuntime, ordinal, type RuntimeServices } from '../engine/runtime';
import { deriveRng } from '../engine/rng';
import type { PlayerController } from '../player/controller';
import { KEYMAP_P2, keymapActive, onKeyDown } from '../player/input';
import type { TagLayer } from '../ui/tags';
import type { BoardRow, TvUi } from '../ui/ui';
import { Highlights, introduction } from '../ui/content';
import { pickLine } from '../../../shared/content/announcer';
import { applyAwards, newStanding, rankStandings, type Award, type RoundResult, type ShowFormat, type StandingsTable } from './format';
import { assignTeams, computeResults, finalWinner } from './results';
import { Roster } from './roster';
import { loadRound, showPlan, type RoundEntry } from './rounds';
import { LOBBY_CAMERA, lobbyStage, podiumStage } from './stages';

export interface ShowDeps {
  scene: THREE.Scene;
  art: ArtKit;
  audio: AudioKit;
  camera: CameraDirector;
  ui: TvUi;
  tags: TagLayer;
  net: HostNet | null;
  roster: Roster;
  params: Params;
  format: ShowFormat;
  /** Compile the character shader variants (crown, team colours, FX) once, so nothing compiles mid-round. */
  warmVisual?: (p: PlayerController) => void;
}

const _focus = new THREE.Vector3();
const MUSIC: Record<string, MusicTrack> = { race: 'race', survival: 'survival', team: 'team', final: 'final' };

// A stalled dynamic import or round asset should never lock out the TV controls.
async function loadWithTimeout<T>(job: Promise<T>, id: string) {
  let timer: number | undefined;
  try {
    return await Promise.race([job, new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(new Error(`Loading ${id} timed out`)), 20_000);
    })]);
  } finally {
    window.clearTimeout(timer);
  }
}

export class ShowDirector {
  phase: ShowPhase = 'lobby';
  runtime: RoundRuntime | null = null;
  /** Pending async work (round loading). advance() awaits it in ?shot=1 mode. */
  busy: Promise<void> | null = null;
  time = 0;
  private phaseT = 0;
  private highlights = new Highlights();
  private podiumTour: { rows: BoardRow[]; index: number; nextAt: number; captionAt: number } | null = null;
  private podiumLines: string[] = [];
  private nextCaption = 0;
  private plan: RoundEntry[] = [];
  private roundIdx = 0;
  private info: RoundInfo | null = null;
  private standings: StandingsTable = new Map();
  private result: RoundResult | null = null;
  private awards = new Map<string, Award>();
  private ending = false;
  private endT = 0;
  private countdownStep = -1;
  private join: { url?: string; room?: string } = {};
  private netState: NetState = 'connecting';
  private autostartAt = -1;
  private readonly D: { intro: number; countdown: number; outro: number; finalOutro: number; results: number; standings: number };
  private outroLen = 0;
  private winner: PlayerController | null = null;
  private winnerT = 0;
  private winnerFx = 0;
  private warmed = false;
  private podiumConfettiT = 0;
  private svc: RuntimeServices;
  private awaitingRoom = true;
  private phaseEndsAt?: number;

  constructor(private d: ShowDeps) {
    const f = d.params.fast ? 0.5 : 1;
    this.D = { intro: 7 * f, countdown: 3, outro: 2.5 * f, finalOutro: 6.5 * f, results: 8 * f, standings: 6 * f };
    this.svc = {
      scene: d.scene,
      art: d.art,
      audio: d.audio,
      camera: d.camera,
      seed: d.params.seed,
      announce: (t, s) => d.ui.announce(t, s),
      floatText: (p, t, c) => d.tags.floatText(p, t, c),
      feed: (t, c) => d.ui.feed(t, c),
      haptic: (p, pattern) => this.haptic(p, pattern),
      statusChanged: (p) => this.sendStatus(p),
    };
    d.roster.onAdded = (p) => this.onPlayerAdded(p);
    d.roster.onRemoved = (p) => this.onPlayerRemoved(p);
    d.roster.onChanged = () => this.refreshLobby();
    d.roster.onVisual = (p) => {
      if (this.phase === 'lobby') p.visual?.emote('wave');
    };
    onKeyDown((code) => this.onKey(code));
  }

  get players() {
    return this.d.roster.players;
  }

  attachNet(net: HostNet) {
    this.d.net = net;
  }

  // ---- entry points -----------------------------------------------------------------------
  async init() {
    if (this.d.params.round) await this.startSingleRound(this.d.params.round);
    else if (this.d.params.podium) {
      this.standings = new Map(this.players.map((p, i) => [p.id, { ...newStanding(p.id), points: 60 - i * 5, wins: i < 3 ? 1 : 0, crown: i === 0 }]));
      await this.enterPodium();
    } else await this.enterLobby();
  }

  /** Wait for pending async work (round loads). */
  async settle() {
    while (this.busy) await this.busy;
  }

  private run(task: () => Promise<void>) {
    const p = task()
      .catch(async (e) => {
        console.error(e);
        await this.enterLobby();
        this.d.ui.announce('Round unavailable. Back to the lobby!', 3);
      })
      .finally(() => {
        if (this.busy === p) this.busy = null;
      });
    this.busy = p;
    return p;
  }

  // ---- net ------------------------------------------------------------------------------------
  onNetState(s: NetState) {
    this.netState = s;
    if (s !== 'online') this.awaitingRoom = true;
    const messages: Record<NetState, string> = {
      online: '',
      connecting: 'Reconnecting to server…',
      offline: this.d.params.offline ? 'Offline mode' : 'Server not reachable — offline mode',
      replaced: 'Another TV tab took over. Close this tab.',
      'room-required': 'Room already open. Retrying… Use ?room=ABCD with the code in the terminal to take over.',
    };
    this.d.ui.setNetStatus(messages[s]);
    if (s !== 'online') for (const input of this.d.roster.netInputs.values()) input.reset();
    this.refreshLobby();
  }

  onNet(msg: ServerToHost | Extract<ServerToPhone, { t: 'presets' }>) {
    const r = this.d.roster;
    switch (msg.t) {
      case 'presets':
        r.setPresets(msg.presets);
        break;
      case 'room':
        this.join = { url: msg.joinUrl, room: msg.room };
        r.setPresets(msg.presets);
        for (const p of msg.players) r.upsertNet(p);
        // Drop phone players the server no longer knows about.
        for (const p of [...r.players]) if (!r.localKind(p) && !msg.players.some((q) => q.id === p.id)) r.remove(p.id);
        this.refreshLobby();
        // A preset claim also sends a snapshot. Only a new socket needs phase replay.
        if (this.awaitingRoom) {
          this.awaitingRoom = false;
          this.publishPhase();
          for (const p of this.players) this.sendStatus(p);
        }
        break;
      case 'player-joined':
        r.upsertNet(msg.player);
        break;
      case 'player-updated':
        r.upsertNet(msg.player);
        break;
      case 'player-left':
        r.remove(msg.playerId);
        break;
      case 'input':
        r.netInputs.get(msg.playerId)?.push(msg.seq, msg.input);
        break;
      case 'emote':
        this.emote(msg.playerId, msg.emote);
        break;
      case 'ready':
        if (msg.ready) r.ready.add(msg.playerId);
        else r.ready.delete(msg.playerId);
        this.refreshLobby();
        break;
      case 'start-show':
        this.requestStart();
        break;
    }
  }

  private emote(id: string, e: EmoteId) {
    const p = this.d.roster.get(id);
    if (!p?.visual) return;
    if (this.phase === 'playing' && p.active) return; // no emotes mid-run
    p.visual.emote(e);
  }

  private haptic(p: PlayerController, pattern: number[]) {
    if (this.d.roster.netInputs.has(p.id)) this.d.net?.toPlayer(p.id, { t: 'haptic', pattern });
  }

  private teamInfo(t: Team | null): TeamInfo | undefined {
    return t ? { id: t.id, name: t.name, color: t.color } : undefined;
  }

  private sendStatus(p: PlayerController) {
    if (!this.d.net || !this.d.roster.netInputs.has(p.id)) return;
    let place: number | undefined;
    let score: number | undefined;
    if (this.phase === 'round-results') {
      place = this.result?.placements.find(r => r.playerId === p.id)?.place;
      score = this.awards.get(p.id)?.points;
    } else if (this.phase === 'standings' || this.phase === 'final-podium') {
      const row = this.standings.get(p.id);
      place = row?.rank;
      score = row?.points;
    } else if (this.runtime && p.status === 'finished') {
      place = this.runtime.finishOrder.indexOf(p) + 1;
    } else if ((this.runtime?.chase || this.runtime?.def.kind === 'survival') && p.status === 'eliminated') {
      place = this.runtime.players.length - this.runtime.elimOrder.indexOf(p);
    }
    this.d.net.toPlayer(p.id, { t: 'status', status: p.status, place, score, team: this.teamInfo(p.team) });
  }

  private broadcastPhase(endsInSec?: number) {
    this.phaseEndsAt = endsInSec === undefined ? undefined : Date.now() + Math.round(endsInSec * 1000);
    this.publishPhase();
  }

  private publishPhase() {
    this.d.net?.broadcast({
      t: 'show',
      phase: this.phase,
      round: this.phase === 'lobby' ? undefined : (this.info ?? undefined),
      endsAt: this.phaseEndsAt,
    });
  }

  // ---- keys -------------------------------------------------------------------------------------
  private onKey(code: string) {
    const a = this.d.audio;
    a.unlock().catch(() => {});
    if (code === 'KeyG') this.requestStart();
    else if (code === 'Space' && this.phase === 'standings' && !this.busy) this.run(() => this.nextAfterStandings());
    else if (code === 'KeyN' && !this.busy) {
      switch (this.phase) {
        case 'countdown': this.phaseT = this.D.countdown; break;
        case 'playing': this.runtime?.endRound(); break;
        case 'round-results': this.enterStandings(); break;
        case 'standings': this.run(() => this.nextAfterStandings()); break;
        case 'final-podium':
          if (this.podiumTour) this.finishPodiumTour();
          else this.requestStart();
          break;
        default: this.requestStart();
      }
    } else if (code === 'Escape' && !this.busy && this.phase !== 'lobby' && !this.d.params.round) this.run(() => this.enterLobby());
    else if (code === 'KeyM') {
      this.muted = !this.muted;
      a.setMasterVolume(this.muted ? 0 : 1);
    } else if (code === 'KeyF') {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else document.documentElement.requestFullscreen().catch(() => {});
    } else if (code === 'End' && this.phase === 'playing') this.runtime?.endRound();
    else if (this.phase === 'lobby' && this.d.params.keyboard && this.players.length < 12) {
      if (code === 'Space' && !this.d.roster.get('kb1')) this.d.roster.addKeyboard(1);
      if (KEYMAP_P2.jump.includes(code) && !this.d.roster.get('kb2') && keymapActive(KEYMAP_P2)) this.d.roster.addKeyboard(2);
    }
  }
  private muted = false;
  /** Standings hold until Space is pressed, except in automated/single-round modes. */
  private waitForSpace() {
    return !this.d.params.round && !this.d.params.autostart && !this.d.params.fast;
  }

  requestStart() {
    if (this.busy) return;
    if (this.phase === 'lobby') this.run(() => this.startShow());
    else if (this.phase === 'final-podium') this.run(() => this.enterLobby());
    else if (this.phase === 'round-intro') this.enterCountdown();
  }

  // ---- roster changes ------------------------------------------------------------------------------
  private onPlayerAdded(p: PlayerController) {
    if (this.phase === 'lobby' && this.runtime?.opts.freeRoam && !this.runtime.players.includes(p)) {
      this.runtime.addPlayer(p);
      p.visual?.emote('wave');
      this.d.audio.play('join');
    } else if (this.phase !== 'lobby' || (this.runtime && !this.runtime.opts.freeRoam)) {
      p.status = 'spectating';
      this.sendStatus(p);
    }
    this.refreshLobby();
  }

  private onPlayerRemoved(p: PlayerController) {
    this.d.tags.remove(p.id);
    this.standings.delete(p.id);
    const rt = this.runtime;
    if (!rt || !rt.players.includes(p)) return;
    if (rt.opts.freeRoam) rt.removePlayer(p);
    else {
      // Mid-round: freeze & hide; results treat them as did-not-finish.
      if (p.attached) p.freeze('eliminated');
      p.hidden = true;
      if (p.visual) p.visual.object.visible = false;
      if (p.status === 'playing' || p.status === 'waiting') p.status = 'spectating';
    }
  }

  private refreshLobby() {
    if (this.phase !== 'lobby' || this.d.params.round) return;
    const online = this.netState === 'online' && !!this.join.url;
    this.d.ui.showLobby({ url: this.join.url, room: this.join.room, offline: !online });
    const vip = this.d.roster.vipId;
    this.d.ui.setLobbyPlayers(
      this.players.map((p) => ({ profile: p.profile, ready: this.d.roster.ready.has(p.id), vip: p.id === vip, local: this.d.roster.localKind(p) })),
    );
  }

  // ---- phases ------------------------------------------------------------------------------------------
  private disposeRuntime() {
    this.runtime?.dispose();
    this.runtime = null;
  }

  async enterLobby() {
    this.podiumTour = null;
    this.phase = 'lobby';
    this.phaseT = 0;
    this.info = null;
    this.ending = false;
    this.disposeRuntime();
    this.d.roster.balance([]);
    this.d.ui.hideHud();
    this.d.ui.clearScreen();
    this.d.ui.clearCaptions();
    for (const p of this.players) {
      p.status = 'waiting';
      p.team = null;
      p.setDeco({ crown: false, teamColor: null, ghost: false });
    }
    const rt = new RoundRuntime(lobbyStage, this.players, this.svc, { freeRoam: true });
    this.runtime = rt;
    await rt.load();
    rt.startPlaying();
    rt.wanderRadius = 7;
    this.d.camera.setShot(LOBBY_CAMERA.position, LOBBY_CAMERA.lookAt, { fov: 50 });
    this.d.tags.enabled = true;
    this.d.audio.music('lobby');
    this.refreshLobby();
    this.broadcastPhase();
    for (const p of this.players) this.sendStatus(p);
    if (this.d.params.autostart) this.autostartAt = this.time + 3;
  }

  private async startShow() {
    if (this.phase !== 'lobby') return;
    if (!this.players.some(p => p.profile.connected)) {
      this.d.ui.announce('Waiting for players!', 2);
      return;
    }
    const plan = this.d.format.planRounds(showPlan(this.d.params.rounds));
    if (!plan.length) {
      this.d.ui.announce('No rounds found!', 3);
      return;
    }
    this.plan = plan;
    this.standings = new Map(this.players.map((p) => [p.id, newStanding(p.id)]));
    for (const p of this.players) p.setDeco({ crown: false });
    this.d.audio.play('jingle');
    this.highlights = new Highlights();
    await this.loadRoundAt(0);
  }

  private async startSingleRound(id: string) {
    this.plan = [{ id, standIn: false, load: () => loadRound(id) }];
    this.standings = new Map(this.players.map((p) => [p.id, newStanding(p.id)]));
    await this.loadRoundAt(0);
  }

  private async loadRoundAt(i: number) {
    this.roundIdx = i;
    const entry = this.plan[i];
    const def: RoundDefinition = await loadWithTimeout(entry.load(), entry.id);
    const total = this.plan.length;
    const isFinal = def.kind === 'final' || (i === total - 1 && total > 1);
    // Participants (format decides), the rest spectate.
    for (const p of this.players) if (!this.standings.has(p.id)) this.standings.set(p.id, newStanding(p.id));
    const available = this.d.roster.entrants();
    if (!available.length && !this.d.params.round) return this.enterLobby();
    this.disposeRuntime();
    const selected = this.d.format.participants(i, total, available.map((p) => p.id), this.standings);
    // ?round= is the single-round test harness and must preserve explicit bot counts.
    const ids = this.d.params.round ? selected : this.d.roster.balance(selected);
    for (const id of ids) if (!this.standings.has(id)) this.standings.set(id, newStanding(id));
    const participants = this.players.filter((p) => ids.includes(p.id));
    for (const p of this.players) {
      p.team = null;
      p.status = ids.includes(p.id) ? 'waiting' : 'spectating';
    }
    let teams: Team[] = [];
    if (def.kind === 'team') {
      const n = def.teamCount?.(participants.length) ?? 2;
      teams = assignTeams(participants, n, this.standings, deriveRng(this.d.params.seed, `teams${i}`));
    }
    this.d.ui.clearScreen();
    this.d.ui.hideHud();
    const rt = new RoundRuntime(def, participants, this.svc, { teams });
    rt.onEnded = () => this.onRoundEnded();
    this.runtime = rt;
    this.winner = null;
    if (def.props?.length) await loadWithTimeout(this.d.art.preload([...def.props]), entry.id).catch(() => {});
    await loadWithTimeout(rt.load(), entry.id);
    this.info = { id: def.id, title: def.title, kind: def.kind, tagline: def.place ? `${def.place} · ${def.tagline}` : def.tagline, howTo: def.howTo, index: i + 1, total };
    this.isFinal = isFinal;
    this.enterIntro();
  }
  private isFinal = false;

  private enterIntro() {
    const rt = this.runtime!;
    const info = this.info!;
    this.phase = 'round-intro';
    this.phaseT = 0;
    this.ending = false;
    this.countdownStep = -1;
    const single = !!this.d.params.round && !this.d.params.intro;
    this.d.ui.showIntro(info);
    this.d.tags.enabled = false;
    this.d.audio.music(MUSIC[info.kind] ?? 'race');
    if (!single) this.d.ui.announce(introduction(info), Math.min(4, this.D.intro - 0.5));
    const fly = rt.instance?.introFlyover ?? this.defaultFlyover(rt);
    if (single) this.d.camera.resume(true);
    else this.d.camera.flyover(fly, this.D.intro);
    this.broadcastPhase(single ? 1 : this.D.intro);
    for (const p of this.players) this.sendStatus(p);
    if (single) this.phaseT = this.D.intro - 0.8;
  }

  private defaultFlyover(rt: RoundRuntime): THREE.Vector3[] {
    const inst = rt.instance!;
    const rail = inst.camera.rail ?? inst.botPath;
    const off = inst.camera.offset ?? new THREE.Vector3(0, 10, 13);
    if (rail && rail.length > 1) {
      const end = rail[rail.length - 1];
      const mid = rail[Math.floor(rail.length / 2)];
      const start = rail[0];
      return [end.clone().add(new THREE.Vector3(6, 22, 6)), mid.clone().add(new THREE.Vector3(-8, 16, 4)), start.clone().add(off.clone().multiplyScalar(1.1))];
    }
    const c = inst.camera.center ?? inst.camera.lookAt ?? new THREE.Vector3();
    const r = 24;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 4; i++) {
      const a = Math.PI * 0.9 + (i / 4) * Math.PI * 0.6;
      pts.push(new THREE.Vector3(c.x + Math.cos(a) * r, c.y + 16 - i * 1.5, c.z + Math.sin(a) * r * -1));
    }
    pts.push(c.clone().add(off));
    return pts;
  }

  private enterCountdown() {
    if (this.phase !== 'round-intro') return;
    this.phase = 'countdown';
    this.phaseT = 0;
    this.countdownStep = -1;
    this.d.ui.clearScreen();
    this.d.ui.clearCaptions();
    this.d.camera.resume(false);
    this.d.tags.enabled = true;
    this.broadcastPhase(this.D.countdown);
  }

  private enterPlaying() {
    const rt = this.runtime!;
    const info = this.info!;
    this.phase = 'playing';
    this.phaseT = 0;
    rt.startPlaying();
    this.d.ui.showHud(info.title, info.index, info.total);
    this.d.ui.setTimer(rt.timeLeft());
    this.broadcastPhase(rt.def.timeLimitSec);
    for (const p of rt.players) {
      if (!p.active) continue;
      p.status = 'playing';
      this.sendStatus(p);
      this.haptic(p, [120]);
    }
  }

  private onRoundEnded() {
    const rt = this.runtime!;
    this.ending = true;
    this.endT = 0;
    this.highlights.record(rt);
    this.outroLen = this.D.outro;
    this.winner = null;
    // Finals: hold on the winner (close-up, celebrate, confetti) instead of following the pack.
    const champ = finalWinner(rt);
    // A caught champion may be under the track or inside the avalanche.
    if (champ?.status === 'eliminated') {
      this.d.ui.announce(`${champ.profile.name} wins the crown!`, this.outroLen);
      return;
    }
    if (champ?.visual && champ.attached) {
      this.winner = champ;
      this.winnerT = 0;
      this.winnerFx = 0;
      this.outroLen = this.D.finalOutro;
      rt.keepVisible(champ);
      // Keep the climb's approach direction through the celebration. The
      // rising cloud is below the disc, so there's no wall to shoot around.
      this.d.camera.spotlight(champ, rt.def.id === 'star-on-top'
        ? { offset: new THREE.Vector3(1.4, 2.6, 5.2) } : undefined);
      champ.visual.emote('celebrate');
      this.d.ui.announce(`${champ.profile.name} ${rt.def.id === 'star-on-top' ? 'wins the star' : 'takes the crown'}!`, this.outroLen - 0.6);
      return;
    }
    this.d.ui.announce(pickLine('round-over'), Math.min(2, this.D.outro - 0.4));
    this.d.camera.shake(0.15, 0.3);
  }

  /** Winner moment: keep celebrating and throwing confetti while the outro runs. */
  private winnerMoment(dt: number) {
    const w = this.winner;
    if (!w?.visual) return;
    this.winnerT += dt;
    this.winnerFx -= dt;
    if (this.winnerFx <= 0) {
      this.winnerFx = 0.75;
      const a = this.winnerT * 2.4;
      this.d.art.effects.confetti(this.d.scene, w.position.clone().add(new THREE.Vector3(Math.cos(a) * 0.9, 2.3, Math.sin(a) * 0.9)));
    }
    // Re-trigger the emote when it ends: celebrate, then a dance.
    if (this.winnerT > 0.1 && Math.floor(this.winnerT / 2.2) !== Math.floor((this.winnerT - dt) / 2.2)) {
      w.visual.emote(Math.floor(this.winnerT / 2.2) % 2 ? 'dance' : 'celebrate');
    }
  }

  private enterResults() {
    const rt = this.runtime!;
    const info = this.info!;
    this.phase = 'round-results';
    this.phaseT = 0;
    this.ending = false;
    const result = computeResults(rt, { index: info.index, total: info.total, isFinal: this.isFinal });
    this.result = result;
    this.awards = applyAwards(this.d.format, this.standings, result);
    for (const p of this.players) p.setDeco({ crown: !!this.standings.get(p.id)?.crown });
    const byId = new Map(this.players.map((p) => [p.id, p]));
    const rows: BoardRow[] = [];
    for (const r of result.placements) {
      const p = byId.get(r.playerId);
      if (!p) continue;
      const a = this.awards.get(r.playerId);
      rows.push({ profile: p.profile, place: r.place, detail: r.detail, points: a?.points ?? 0, extra: a?.note ? `★ ${a.note}` : 'pts', crown: this.standings.get(p.id)?.crown });
      // Celebrate / sulk.
      if (p.visual && p.attached && !p.hidden) p.visual.emote(r.place === 1 ? 'celebrate' : r.place <= 3 ? 'dance' : r.place === result.placements.length && result.placements.length > 2 ? 'cry' : 'laugh');
    }
    const teams = result.teams.map((t) => ({ name: `${ordinal(t.place)} · ${t.name}`, color: t.color, score: t.score }));
    this.d.tags.enabled = false;
    this.d.ui.showResults(info.title, `Round ${info.index} of ${info.total} · results`, rows, teams);
    this.d.audio.music('results');
    this.broadcastPhase(this.D.results);
    for (const p of this.players) this.sendStatus(p);
  }

  private enterStandings() {
    this.phase = 'standings';
    this.phaseT = 0;
    const ranked = rankStandings(this.d.format, this.standings);
    const max = Math.max(1, ...ranked.map((s) => s.points));
    const byId = new Map(this.players.map((p) => [p.id, p]));
    const rows: BoardRow[] = [];
    for (const s of ranked) {
      const p = byId.get(s.playerId);
      if (!p) continue;
      rows.push({
        profile: p.profile,
        place: s.rank,
        detail: s.lastPoints ? `+${s.lastPoints} this round` : '—',
        points: s.points,
        delta: s.prevRank ? s.prevRank - s.rank : 0,
        bar: s.points / max,
        crown: s.crown,
      });
    }
    const left = this.plan.length - (this.roundIdx + 1);
    this.d.ui.showStandings('Standings', left > 0 ? `${left} round${left > 1 ? 's' : ''} to go` : 'Final standings', rows,
      this.waitForSpace() ? `<kbd>Space</kbd> ${left > 0 ? 'Start the next game' : 'Show the podium'}` : undefined);
    // User request 2026-12-24: the next game waits for Space on the TV computer.
    this.broadcastPhase(this.waitForSpace() ? undefined : this.D.standings);
    for (const p of this.players) this.sendStatus(p);
  }

  private async nextAfterStandings() {
    const more = this.roundIdx + 1 < this.plan.length && !this.d.format.isOver?.(this.roundIdx, this.plan.length, this.standings);
    if (this.d.params.round) await this.loadRoundAt(0);
    else if (more) await this.loadRoundAt(this.roundIdx + 1);
    else await this.enterPodium();
  }

  private async enterPodium() {
    // Spectators joining during the final round haven't had a round boundary yet.
    for (const p of this.players) if (!this.standings.has(p.id)) this.standings.set(p.id, newStanding(p.id));
    const ranked = rankStandings(this.d.format, this.standings);
    const byId = new Map(this.players.map((p) => [p.id, p]));
    if (!ranked.length) return this.enterLobby();
    const ordered = ranked.map((s) => byId.get(s.playerId)).filter((p): p is PlayerController => !!p);
    this.disposeRuntime();
    this.d.ui.hideHud();
    this.d.ui.clearScreen();
    this.d.ui.clearCaptions();
    this.phase = 'final-podium';
    this.phaseT = 0;
    this.info = null;
    for (const p of ordered) {
      p.team = null;
      p.status = 'waiting';
    }
    const rt = new RoundRuntime(podiumStage(), ordered, this.svc, { freeRoam: true });
    this.runtime = rt;
    await rt.load();
    for (const p of ordered) p.setDeco({ crown: !!this.standings.get(p.id)?.crown, teamColor: null });
    const rows: BoardRow[] = ranked.map((s) => ({
      profile: byId.get(s.playerId)!.profile,
      place: s.rank,
      detail: `${s.wins} win${s.wins === 1 ? '' : 's'}`,
      points: s.points,
      crown: s.crown,
    }));
    // Start wide on the stage's fixed camera. Count from when scenery is ready.
    this.phaseT = 0;
    this.podiumTour = { rows, index: rows.length, nextAt: 1.6, captionAt: Infinity };
    this.d.ui.showPodiumPlayer();
    this.d.audio.music('podium');
    this.d.audio.play('fanfare');
    this.d.tags.enabled = false;
    this.broadcastPhase();
    for (const p of this.players) this.sendStatus(p);
  }

  private updatePodiumTour() {
    const tour = this.podiumTour!;
    if (this.phaseT >= tour.nextAt) {
      // Keep the final order (including shared places), skipping players who left.
      while (--tour.index >= 0) {
        const row = tour.rows[tour.index];
        const player = this.d.roster.get(row.profile.id);
        if (!player?.attached) continue;
        const medal = row.place <= 3;
        // The celebration starts with a jumping spin. Land on the smiling face.
        const travelSec = medal ? 1.15 : 0.8;
        this.d.camera.spotlight(player, {
          offset: new THREE.Vector3(0, 1.24, 1.65), height: 1.02, fov: 45, travelSec,
        });
        player.visual?.emote(medal ? 'celebrate' : 'wave');
        this.d.ui.showPodiumPlayer();
        tour.captionAt = this.phaseT + travelSec;
        tour.nextAt += Math.min(3, 32 / tour.rows.length);
        return;
      }
      this.finishPodiumTour();
    } else if (this.phaseT >= tour.captionAt) {
      const row = tour.rows[tour.index];
      this.d.ui.showPodiumPlayer(row, ordinal(row.place));
      tour.captionAt = Infinity;
    }
  }

  private finishPodiumTour() {
    const { rows } = this.podiumTour!;
    this.podiumTour = null;
    this.d.camera.resume();
    this.d.roster.get(rows[0].profile.id)?.visual?.emote('celebrate');
    this.d.ui.showPodium(rows[0].profile, rows[0].points, rows, 'Press <kbd>G</kbd> to return to the lobby');
    this.d.ui.announce(pickLine('podium-winner', { name: rows[0].profile.name }), 3);
    this.podiumLines = this.highlights.captions(this.runtime!.players);
    this.phaseT = 0;
    this.nextCaption = 3.6;
    this.podiumConfettiT = 0;
  }

  // ---- loop -----------------------------------------------------------------------------------------------
  fixedStep(dt: number) {
    this.time += dt;
    this.phaseT += dt;
    const rt = this.runtime;
    rt?.fixedStep(dt);
    if (this.busy) return;

    switch (this.phase) {
      case 'lobby':
        if (this.autostartAt >= 0 && this.time >= this.autostartAt) {
          this.autostartAt = -1;
          this.requestStart();
        }
        break;
      case 'round-intro':
        if (this.phaseT >= this.D.intro) this.enterCountdown();
        break;
      case 'countdown': {
        const step = Math.floor(this.phaseT);
        if (step !== this.countdownStep && step < 3) {
          this.countdownStep = step;
          this.d.ui.countdown(3 - step);
          this.d.audio.play('countdown-tick');
        }
        if (this.phaseT >= this.D.countdown) {
          this.d.ui.countdown(0);
          this.d.audio.play('countdown-go');
          this.enterPlaying();
        }
        break;
      }
      case 'playing': {
        if (!rt) break;
        this.d.ui.setTimer(rt.timeLeft());
        if (!this.ending && rt.timeLeft() <= 10 && rt.timeLeft() + dt > 10) {
          this.d.ui.announce(pickLine('time-running-out'), 2);
        }
        const n = rt.players.length;
        if (rt.def.kind === 'survival') this.d.ui.setCounter(`Alive: ${rt.players.filter((p) => p.status === 'playing').length}/${n}`);
        else if (rt.def.kind === 'final') {
          // One slot: whoever grabs it wins.
          const champ = this.ending ? finalWinner(rt) : rt.finishOrder[0];
          this.d.ui.setCounter(champ ? `★ ${champ.profile.name}` : '★ Winner: ?');
        } else if (rt.def.kind === 'race' && rt.chase) {
          this.d.ui.setCounter(`Finished: ${rt.finishOrder.length} · Out: ${rt.elimOrder.length}`);
        } else if (rt.def.kind === 'race') {
          const need = Math.max(1, Math.min(n, rt.def.raceQualifyCount?.(n) ?? n));
          this.d.ui.setCounter(`Finished: ${rt.finishOrder.length}/${need}`);
        }
        else if (rt.teams.length) this.d.ui.setCounter(rt.teams.map((t) => `${t.name.replace('Team ', '')} ${t.score}`).join(' · '));
        if (this.ending) {
          this.endT += dt;
          this.winnerMoment(dt);
          if (this.endT >= (this.outroLen || this.D.outro)) this.enterResults();
        }
        break;
      }
      case 'round-results':
        if (this.phaseT >= this.D.results) this.enterStandings();
        break;
      case 'standings':
        if (!this.waitForSpace() && this.phaseT >= this.D.standings) this.run(() => this.nextAfterStandings());
        break;
      case 'final-podium':
        if (this.podiumTour) {
          this.updatePodiumTour();
          break;
        }
        if (this.podiumLines.length && this.phaseT >= this.nextCaption) {
          this.d.ui.announce(this.podiumLines.shift()!, 3.6);
          this.d.audio.play('jingle', { volume: 0.45 });
          this.nextCaption += 4.2;
        }
        this.podiumConfettiT -= dt;
        if (this.podiumConfettiT <= 0 && this.phaseT < 20) {
          this.podiumConfettiT = 1.6;
          const x = (Math.sin(this.time * 3.1) * 2.5) | 0;
          this.d.art.effects.confetti(this.d.scene, new THREE.Vector3(x, 4, -1));
        }
        break;
    }
  }

  render(dt: number, alpha: number) {
    const rt = this.runtime;
    if (!this.warmed && this.d.warmVisual) {
      // Once the first character is in the scene, compile its shader variants (see main.ts).
      const p = this.players.find((q) => q.visual?.object.parent);
      if (p) {
        this.warmed = true;
        this.d.warmVisual(p);
        p.setDeco({}); // Restore the crown when opening straight onto the podium.
      }
    }
    if (rt) rt.render(dt, alpha);
    else for (const p of this.players) p.renderIdle(dt);
    this.d.camera.update(dt, rt?.framed() ?? []);
    if (rt && this.d.camera.shadowFocus(_focus)) {
      // Keep the shadow box on the action: tight = crisp shadows on the faces we care about.
      const dist = this.d.camera.camera.position.distanceTo(_focus);
      rt.setShadowFocus(_focus, THREE.MathUtils.clamp(dist * 1.4 + 6, 20, 30));
    }
    this.d.tags.update(dt, this.d.camera.camera, rt?.players ?? [], window.innerWidth, window.innerHeight);
    this.d.ui.tick(dt);
  }
}
