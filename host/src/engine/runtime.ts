// RoundRuntime: hosts one RoundDefinition — builds the RoundContext, spawns players, runs the
// fixed-step loop (round → kinematics → players → Rapier → players), tracks results and
// end conditions. Also used for the built-in lobby and podium stages.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { ArtKit, EnvironmentHandle } from '../art/types';
import type { AudioKit, SfxName } from '../audio/types';
import type {
  PlayerHandle,
  RoundContext,
  RoundDefinition,
  RoundFx,
  RoundInstance,
  Team,
} from '../rounds/types';
import { pickLine } from '../../../shared/content/announcer';
import { PhysicsWorld } from './physics';
import { CameraDirector, type Chase, Rail } from './camera';
import { deriveRng, type Rng } from './rng';
import type { PlayerController, PlayerWorld } from '../player/controller';
import { BotBrain, type BotEnv } from '../player/bot';

export interface RuntimeServices {
  scene: THREE.Scene;
  art: ArtKit;
  audio: AudioKit;
  camera: CameraDirector;
  seed: number;
  announce(text: string, durationSec?: number): void;
  floatText(p: PlayerController, text: string, color?: string): void;
  feed(text: string, color?: string): void;
  haptic(p: PlayerController, pattern: number[]): void;
  /** A player's round status changed (finished/eliminated/…): push to phone. */
  statusChanged(p: PlayerController): void;
}

export type RuntimePhase = 'loading' | 'intro' | 'countdown' | 'playing' | 'ended';

export interface RuntimeOptions {
  /** Free roam: no end conditions, players can join/leave (lobby). */
  freeRoam?: boolean;
  teams?: Team[];
}

const _v = new THREE.Vector3();

export class RoundRuntime implements RoundContext, PlayerWorld, BotEnv {
  // RoundContext
  readonly scene: THREE.Scene;
  readonly root = new THREE.Group();
  readonly physics: PhysicsWorld;
  readonly world: RAPIER.World;
  readonly RAPIER = RAPIER;
  readonly art: ArtKit;
  readonly audio: AudioKit;
  readonly fx: RoundFx;
  readonly rng: Rng;
  players: PlayerController[];
  readonly teams: Team[];
  elapsed = 0;
  chase: Chase | null = null;

  // runtime state
  instance: RoundInstance | null = null;
  phase: RuntimePhase = 'loading';
  controlEnabled = false;
  time = 0;
  killY = -30;
  readonly finishOrder: PlayerController[] = [];
  readonly elimOrder: PlayerController[] = [];
  readonly scores = new Map<string, number>();
  /** Round time (s) when each player finished / was eliminated. */
  readonly times = new Map<string, number>();
  endReason: 'time' | 'done' | 'round' | null = null;
  onEnded: (() => void) | null = null;
  readonly wanderCenter = new THREE.Vector3();
  wanderRadius = 6;

  private env: EnvironmentHandle | null = null;
  private progressRail: Rail | null = null;
  private framePlayers: PlayerController[] = [];
  private hideAt = new Map<PlayerController, number>();
  private disposed = false;

  constructor(
    readonly def: RoundDefinition,
    players: PlayerController[],
    private svc: RuntimeServices,
    readonly opts: RuntimeOptions = {},
  ) {
    this.scene = svc.scene;
    this.art = svc.art;
    this.audio = svc.audio;
    this.players = [...players];
    this.teams = opts.teams ?? [];
    this.rng = deriveRng(svc.seed, def.id);
    this.physics = new PhysicsWorld();
    this.world = this.physics.world;
    this.root.name = `round:${def.id}`;
    const s = svc;
    this.fx = {
      shake: (i, d) => s.camera.shake(i, d),
      haptic: (p, pattern) => s.haptic(p as PlayerController, pattern),
      announce: (text, d) => s.announce(text, d),
      floatText: (p, text, color) => s.floatText(p as PlayerController, text, color),
    };
  }

  get camForward() {
    return this.svc.camera.forward;
  }
  get camRight() {
    return this.svc.camera.right;
  }
  get camera() {
    return this.svc.camera;
  }

  async load() {
    this.scene.add(this.root);
    this.env = this.art.applyEnvironment(this.scene, this.def.environment);
    const inst = await this.def.create(this);
    if (this.disposed) {
      inst.dispose();
      return;
    }
    this.instance = inst;
    this.killY = inst.killY;
    this.camera.setRound(inst.camera);
    this.chase = this.camera.chase;
    const railPts = inst.camera.rail ?? inst.botPath;
    if (this.chase) this.progressRail = this.chase.rail;
    else if (railPts && railPts.length > 1) this.progressRail = new Rail(railPts);
    if (inst.camera.center) this.wanderCenter.copy(inst.camera.center);
    const spawns = inst.getSpawnPoints(this.players.length);
    this.players.forEach((p, i) => {
      if (p.status !== 'spectating') this.spawn(p, spawns[i] ?? spawns[spawns.length - 1]);
    });
    if (!this.progressRail && spawns.length) {
      // Wander around the spawn centroid.
      this.wanderCenter.set(0, 0, 0);
      for (const s of spawns) this.wanderCenter.add(s.position);
      this.wanderCenter.divideScalar(spawns.length);
    }
    this.phase = 'intro';
  }

  private spawn(p: PlayerController, sp: { position: THREE.Vector3; yaw: number }) {
    p.attach(this, sp);
    p.status = this.opts.freeRoam ? 'waiting' : 'playing';
    if (p.visual) this.scene.add(p.visual.object);
    if (p.source instanceof BotBrain) p.source.reset();
    p.setDeco({ teamColor: p.team?.color ?? null });
  }

  /** Lobby: add a late joiner. */
  addPlayer(p: PlayerController) {
    if (this.players.includes(p)) return;
    this.players.push(p);
    if (!this.instance) return; // load() will spawn everyone after async scenery loads.
    const spawns = this.instance.getSpawnPoints(Math.min(12, this.players.length));
    const sp = spawns[this.players.length - 1] ?? spawns[0];
    this.spawn(p, { position: this.findFreeSpot(sp.position, p), yaw: sp.yaw });
  }

  removePlayer(p: PlayerController) {
    const i = this.players.indexOf(p);
    if (i < 0) return;
    this.players.splice(i, 1);
    if (p.attached) {
      p.freeze('eliminated');
      p.detach();
      this.physics.removeBody(p.body);
    }
    if (p.visual) p.visual.object.removeFromParent();
  }

  startPlaying() {
    this.phase = 'playing';
    this.controlEnabled = true;
    this.elapsed = 0;
    this.instance?.start?.();
  }

  // ---- RoundContext: results -------------------------------------------------------
  finish(player: PlayerHandle) {
    const p = player as PlayerController;
    if (p.status !== 'playing' || this.phase !== 'playing') return;
    p.status = 'finished';
    this.finishOrder.push(p);
    this.times.set(p.id, this.elapsed);
    p.freeze('finished');
    p.visual?.emote('celebrate');
    this.hideAt.set(p, this.time + 2.0);
    const place = this.finishOrder.length;
    this.svc.feed(`${ordinal(place)} ${p.profile.name}`, p.profile.color);
    this.sfx('finish');
    this.art.effects.sparkle(this.scene, p.position.clone().setY(p.position.y + 1));
    if (place === 1) this.svc.announce(pickLine('first-finisher', { name: p.profile.name, place: '1st place' }), 2.2);
    this.svc.haptic(p, [60, 40, 60, 40, 200]);
    this.svc.statusChanged(p);
  }

  eliminate(player: PlayerHandle) {
    const p = player as PlayerController;
    if (p.status !== 'playing') return;
    p.status = 'eliminated';
    this.elimOrder.push(p);
    this.times.set(p.id, this.elapsed);
    p.freeze('eliminated');
    this.hideAt.set(p, this.time + 1.2);
    this.svc.feed(`${p.profile.name} is out!`, p.profile.color);
    this.sfx('eliminated');
    this.svc.haptic(p, [300]);
    this.svc.statusChanged(p);
  }

  addScore(target: PlayerHandle | Team, points: number) {
    if ('players' in target && 'score' in target && !('body' in target)) {
      (target as Team).score += points;
      return;
    }
    const p = target as PlayerController;
    this.scores.set(p.id, (this.scores.get(p.id) ?? 0) + points);
    if (points > 0) this.svc.floatText(p, `+${points}`, '#ffd166');
  }

  endRound() {
    if (this.phase === 'playing') this.end('round');
  }

  /** Keep a finisher on screen (final-round winner) instead of hiding them after 2 s. */
  keepVisible(p: PlayerController) {
    this.hideAt.delete(p);
    p.hidden = false;
    if (p.visual) p.visual.object.visible = true;
  }

  /** Pin the shadow camera on the action (called every frame by the show director). */
  setShadowFocus(center: THREE.Vector3, radius: number) {
    this.env?.setShadowFocus?.(center, radius);
  }

  private end(reason: 'time' | 'done' | 'round') {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    this.endReason = reason;
    this.controlEnabled = false;
    this.sfx('round-end');
    this.onEnded?.();
  }

  // ---- PlayerWorld -------------------------------------------------------------------
  playerOut(p: PlayerController) {
    if (this.opts.freeRoam) {
      p.respawnAt(this.findFreeSpot(p.checkpoint.position, p), p.checkpoint.yaw);
      return;
    }
    if (this.phase === 'playing') p.falls++;
    const decision = this.instance?.onPlayerOut?.(p) ?? (this.def.kind === 'survival' ? 'eliminate' : 'respawn');
    this.sfx('splash', { volume: 0.7 });
    const unsafeCheckpoint = this.chase && this.chase.rail.project(p.checkpoint.position).s < this.chase.catchLine + 2;
    if (this.phase === 'playing' && (decision === 'eliminate' || unsafeCheckpoint)) this.eliminate(p);
    else if (p.status === 'playing' || p.status === 'waiting') this.respawn(p);
  }

  respawn(p: PlayerController, straggler = false) {
    let cp = p.checkpoint.position;
    let yaw = p.checkpoint.yaw;
    // Stragglers can't catch up from an off-screen checkpoint: use the furthest visible one.
    if (this.camera.mode === 'rail' && (straggler || !this.camera.isVisible(_v.copy(cp).setY(cp.y + 0.7), 0.85))) {
      let bestS = straggler ? this.camera.railProgress(p.position) : -Infinity;
      const original = cp;
      for (const o of this.players) {
        const c = o.checkpoint.position;
        const s = this.svc.camera.railProgress(c);
        if (s > bestS && s <= this.svc.camera.focusS + 2 && this.svc.camera.isVisible(_v.copy(c).setY(c.y + 0.7), 0.85)) {
          bestS = s;
          cp = c;
          yaw = o.checkpoint.yaw;
        }
      }
      // Before the first checkpoint, use a grounded pack member rather than
      // repeatedly teleporting a lost runner to the same off-screen spawn.
      if (straggler && cp === original) {
        let nearest = Infinity;
        for (const o of this.players) {
          if (o === p || !o.active || !o.grounded || !this.camera.isVisible(o.position, 0.8)) continue;
          const s = this.camera.railProgress(o.position);
          if (s > bestS && s < nearest) {
            nearest = s;
            cp = o.position;
            yaw = o.checkpoint.yaw;
          }
        }
        if (cp === original) return;
      }
    }
    p.respawnAt(this.findFreeSpot(cp, p), yaw);
  }

  // Spawns and deliberate checkpoint teleports can move farther than one physics step.
  onTeleport(p: PlayerController) {
    if (this.chase) p.progress = this.chase.rail.project(p.position).s;
  }

  findFreeSpot(around: THREE.Vector3, self: PlayerController): THREE.Vector3 {
    const offsets = [
      [0, 0], [0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9], [0.9, 0.9], [-0.9, 0.9], [0.9, -0.9], [-0.9, -0.9],
      [1.8, 0], [-1.8, 0], [0, 1.8], [0, -1.8],
    ];
    for (const [ox, oz] of offsets) {
      const c = new THREE.Vector3(around.x + ox, around.y, around.z + oz);
      const clash = this.players.some(
        (o) => o !== self && o.attached && o.active && Math.hypot(o.position.x - c.x, o.position.z - c.z) < 0.8 && Math.abs(o.position.y - c.y) < 1.6,
      );
      if (!clash) return c;
    }
    return around.clone().setY(around.y + 1.5);
  }

  sfx(name: SfxName, opts?: { volume?: number; rate?: number }) {
    this.audio.play(name, opts);
  }

  puff(at: THREE.Vector3, opts?: { color?: THREE.ColorRepresentation; size?: number }) {
    this.art.effects.puff(this.scene, at, opts);
  }

  haptic(p: PlayerController, pattern: number[]) {
    this.svc.haptic(p, pattern);
  }

  // ---- loop -------------------------------------------------------------------------------
  /** Players the camera should frame. */
  framed(): PlayerController[] {
    this.framePlayers.length = 0;
    for (const p of this.players) if (p.active) this.framePlayers.push(p);
    return this.framePlayers;
  }

  fixedStep(dt: number) {
    if (!this.instance || this.disposed) return;
    const inst = this.instance;
    this.physics.restoreKinematics();
    for (const p of this.players) if (p.source instanceof BotBrain) p.source.think(p, this, dt);
    inst.fixedUpdate(dt, this.elapsed);
    this.physics.prepareKinematics();
    for (const p of this.players) p.preStep(dt);
    this.physics.step();
    for (const p of this.players) p.postStep(dt);

    this.time += dt;
    if (this.phase === 'playing') this.elapsed += dt;

    // Resolve all falls against the same line, after every body's position is current.
    const chase = this.chase;
    if (chase && this.phase === 'playing') {
      let leader = 0;
      for (const p of this.players) if (p.active) {
        p.progress = chase.track(p.position, p.progress);
        leader = Math.max(leader, p.progress);
      }
      chase.advance(dt, this.elapsed, leader);
      // A fast leader can pull the line across several runners in one tick, especially
      // at the end of grace. Record them in the order the line reaches them.
      const caught = this.framed().filter(p => p.progress < chase.catchLine);
      caught.sort((a, b) => a.progress - b.progress);
      for (const p of caught) this.eliminate(p);
    }
    for (const p of this.players) {
      if (!p.active) continue;
      if (p.position.y < this.killY) this.playerOut(p);
      if (!chase && this.progressRail) p.progress = Math.max(p.progress, this.progressRail.project(p.position).s);
    }

    for (const [p, t] of this.hideAt) {
      if (this.time >= t) {
        if (p.visual) p.visual.object.visible = false;
        p.hidden = true;
        this.hideAt.delete(p);
      }
    }

    if (this.phase === 'playing') {
      if (!chase) for (const p of this.camera.stragglers(dt, this.framed())) this.respawn(p, true);
      this.checkEnd();
    }
  }

  private checkEnd() {
    if (this.opts.freeRoam) return;
    const def = this.def;
    const n = this.players.length;
    if (this.elapsed >= def.timeLimitSec) return this.end('time');
    const stillPlaying = this.players.filter((p) => p.status === 'playing').length;
    if (n > 0 && stillPlaying === 0) return this.end('done');
    if (!this.chase && (def.kind === 'race' || def.kind === 'final')) {
      const need = Math.max(1, Math.min(n, def.raceQualifyCount?.(n) ?? n));
      if (this.finishOrder.length >= need) return this.end('done');
    }
    if (def.kind === 'survival') {
      const keep = Math.max(1, def.survivorsToWin?.(n) ?? 1);
      if (n > keep && stillPlaying <= keep) return this.end('done');
      if (n <= keep && stillPlaying === 0) return this.end('done');
    }
  }

  render(dt: number, alpha: number) {
    if (!this.instance || this.disposed) return;
    this.physics.interpolate(alpha);
    for (const p of this.players) p.render(dt, alpha);
    this.instance.update?.(dt, this.elapsed);
    this.env?.update(dt, this.svc.camera.camera);
  }

  timeLeft(): number {
    return Math.max(0, this.def.timeLimitSec - this.elapsed);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    // Return carried props to the round root before disposing the plugin.
    for (const p of this.players) if (p.attached && p.carrying) p.drop();
    try {
      this.instance?.dispose();
    } catch (e) {
      console.error('round dispose failed', e);
    }
    for (const p of this.players) {
      p.detach();
      if (p.visual) {
        p.visual.object.removeFromParent();
        p.visual.object.visible = true;
      }
    }
    this.physics.dispose();
    this.env?.dispose();
    this.root.removeFromParent();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry) m.geometry.dispose();
    });
  }
}

export function ordinal(n: number) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
