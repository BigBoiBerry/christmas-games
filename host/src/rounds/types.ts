// Round plugin API. Every round lives in host/src/rounds/<id>/index.ts and default-exports a
// RoundDefinition. Rounds are auto-discovered (import.meta.glob) — no registry file to edit.
// OWNER: architect. Core implements RoundContext; round authors only consume it.
// Add-only changes allowed; note them in your commit message.
//
// World conventions: Y up, 1 unit = 1 metre. Race courses run from spawn toward -Z.
// CAMERA RULE (changed 2026-12-21 by the user): running rounds use a camera BEHIND the pack —
// players run AWAY from the camera, into the screen. Rail-local offset with POSITIVE Z, e.g.
// (0, 7, 11) (rail-local: -Z = course forward). In chase rounds the catch line is then the
// bottom edge of the screen. Controls are camera-relative (stick up = away from the camera =
// forward along the course). Arena rounds: keep the camera on the side players
// mostly face. Player capsule:
// radius 0.35 m, height 1.4 m. Run speed ~7 m/s, jump apex ~1.6 m, dive ~4 m forward lunge.
// Keep every gap/obstacle tuned to those numbers.
import type * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { InputState, PlayerId, PlayerProfile, PlayerRoundStatus, RoundKind } from '../../../shared/protocol';
import type { ArtKit, EnvironmentPreset, PropName } from '../art/types';
import type { AudioKit } from '../audio/types';
import type { MotorState } from '../character/types';

export interface RoundDefinition {
  /** kebab-case, must equal the folder name. */
  id: string;
  title: string;
  kind: RoundKind;
  /** One punchy sentence for the intro card and phones. */
  tagline: string;
  /** Real local place the round is set in, shown before the tagline, e.g. "Grimstad harbour". Add-only. */
  place?: string;
  /** Short control/goal hint, e.g. "Reach the top! DIVE under the presses." */
  howTo: string;
  environment: EnvironmentPreset;
  /** Art props this round loads in `create()`. Core preloads them in parallel before `create()`
   *  runs, so the load doesn't stall the intro. Add-only. */
  props?: readonly PropName[];
  /** Hard time limit. Races also end when `raceQualifyCount` players finished. */
  timeLimitSec: number;
  /** Races: end early once this many have finished (default: all players). Receives player count. */
  raceQualifyCount?(playerCount: number): number;
  /** Survival: end when this many remain (default 1). */
  survivorsToWin?(playerCount: number): number;
  /** Team rounds: number of teams for a player count (default 2). */
  teamCount?(playerCount: number): number;
  create(ctx: RoundContext): RoundInstance | Promise<RoundInstance>;
}

export interface SpawnPoint {
  position: THREE.Vector3;
  /** Facing yaw in radians (0 = facing -Z, i.e. down the course). */
  yaw: number;
}

export interface CameraSetup {
  /**
   * 'rail': camera follows the pack's progress along `rail` (ordered points along the course),
   *         framing all active players; stragglers far off-screen get respawned at their
   *         checkpoint by core. Best for races.
   * 'arena': camera frames all active players around `center`, zooming to fit. Survival/team.
   * 'fixed': static shot.
   * 'chase': behind the pack, but the camera advances along `rail` ON ITS OWN at
   *          `chase.speed` and never waits for stragglers. Players caught behind the catch line
   *          are eliminated by core. Shared screen = nobody plays off-screen. Add-only.
   */
  mode: 'rail' | 'arena' | 'fixed' | 'chase';
  /** Required when mode === 'chase'. Add-only. */
  chase?: ChaseSetup;
  rail?: THREE.Vector3[];
  /** Metres to look ahead along the rail. Defaults to 3.5 for a front camera. */
  lead?: number;
  center?: THREE.Vector3;
  /** Camera offset from focus point (rail: in rail-local space, -Z = course forward).
   *  Default (0, 10, 13) = behind. Running rounds use a BEHIND camera, e.g. (0, 7, 11). */
  offset?: THREE.Vector3;
  /** Fixed mode. */
  position?: THREE.Vector3;
  lookAt?: THREE.Vector3;
  /** Field of view, default 50. */
  fov?: number;
  /** Rail only (ignored in arenas and chases): metres behind the leader that zoom-to-fit keeps in frame (default 11 front / 18 behind).
   *  Runners further back may leave the screen; they are only respawned beyond ~15 m. Add-only. */
  window?: number;
  /** Zoom-to-fit limits as a multiple of `offset` (defaults: rail 0.8–2.3, arena 0.7–2.2). Add-only. */
  minZoom?: number;
  maxZoom?: number;
}

/** Auto-scrolling chase (add-only). Progress is measured in metres along `CameraSetup.rail`. */
export interface ChaseSetup {
  /** Scroll speed along the rail in m/s, given seconds since start(). Runners do ~7 m/s on flat
   *  ground; a fair pace is ~4.5 ramping to ~6 (slower through hard sections). */
  speed(elapsed: number): number;
  /** Seconds after start() before the camera starts moving. Default 3. */
  graceSec?: number;
  /** The catch line sits this many metres behind the camera focus along the rail. Default 8.
   *  Any player whose rail progress is behind it is eliminated by core. Rounds should SHOW the
   *  line (avalanche, fog wall…) using `RoundContext.chase`. */
  catchDistance?: number;
  /** If the leader gets more than this far ahead of the focus, the camera speeds up so the
   *  leader stays on screen. Default 9. */
  maxLead?: number;
}

export interface RoundInstance {
  /** Spawn transforms for `count` players (count <= 12). Must not overlap. */
  getSpawnPoints(count: number): SpawnPoint[];
  camera: CameraSetup;
  /** Players below this Y are "out": respawned at checkpoint (races) or handled by onPlayerOut. */
  killY: number;
  /** Ordered waypoints for test bots (races). Bots steer through them, jumping when blocked. */
  botPath?: THREE.Vector3[];
  /** Survival/team: where a bot should go right now (null = wander). */
  botTarget?(player: PlayerHandle): THREE.Vector3 | null;
  /** Multiplier on bot move speed for this round (default 1). Add-only. */
  botSpeed?: number;
  /** Bots treat ground more than this many metres below their feet, just ahead, as an edge to
   *  jump (default: only a missing floor counts). For sloped islands over water. Add-only. */
  botEdgeDrop?: number;
  /** Optional camera flyover for the intro card: ordered points, camera looks along the path. */
  introFlyover?: THREE.Vector3[];
  /** Called once when the countdown ends and players get control. */
  start?(): void;
  /** Fixed-step (60 Hz) update, before the physics step. Move kinematic obstacles here. */
  fixedUpdate(dt: number, time: number): void;
  /** Per render frame: purely visual animation (particles, blinking lights). */
  update?(dt: number, time: number): void;
  /**
   * Player fell below killY. Default for race/final/team: 'respawn' at checkpoint;
   * default for survival: 'eliminate'. Chase: 'respawn' goes to the checkpoint, but if that
   * checkpoint is behind the catch line the player is eliminated instead — set checkpoints
   * every ~8–12 m so a fall costs time, not the round.
   */
  onPlayerOut?(player: PlayerHandle): 'respawn' | 'eliminate';
  dispose(): void;
}

export interface Team {
  id: number;
  name: string;
  color: string;
  players: PlayerHandle[];
  score: number;
}

export type Surface =
  | { type: 'normal' }
  | { type: 'ice' } // very low traction, momentum carries
  | { type: 'bouncy'; strength: number } // trampoline, upward velocity m/s
  | { type: 'conveyor'; velocity: THREE.Vector3 } // adds to grounded player velocity
  | { type: 'sticky' }; // slows players (deep snow)

export interface KinematicBody {
  body: RAPIER.RigidBody;
  /** The mesh you move. Core copies mesh world transform into the body every fixed step
   *  (setNextKinematic*), so moving platforms carry players and hit them correctly. */
  object: THREE.Object3D;
}

export interface PhysicsHelpers {
  /** Fixed collider. Position/rotation from `transform` (default origin). */
  addStatic(desc: RAPIER.ColliderDesc, transform?: { position?: THREE.Vector3; quaternion?: THREE.Quaternion }): RAPIER.Collider;
  /** Static trimesh/hull from a mesh's geometry (use sparingly, prefer primitives). */
  addStaticFromMesh(mesh: THREE.Mesh, shape?: 'trimesh' | 'hull'): RAPIER.Collider;
  /** Kinematic obstacle/platform: animate `object` in fixedUpdate, core syncs the body. */
  addKinematic(object: THREE.Object3D, colliders: RAPIER.ColliderDesc[]): KinematicBody;
  /** Simulated rigid body (snowballs, presents). Core syncs object from body each frame. */
  addDynamic(object: THREE.Object3D, colliders: RAPIER.ColliderDesc[], opts?: { mass?: number; linearDamping?: number; angularDamping?: number; ccd?: boolean }): RAPIER.RigidBody;
  removeBody(body: RAPIER.RigidBody): void;
  /** Trigger volume (not solid). Callbacks fire for players only. */
  addSensor(desc: RAPIER.ColliderDesc, position: THREE.Vector3, cb: { onEnter?(p: PlayerHandle): void; onExit?(p: PlayerHandle): void }): RAPIER.Collider;
  setSurface(collider: RAPIER.Collider, surface: Surface): void;
  /** Knock a player: velocity change (m/s) plus optional tumble time (no control). */
  hit(player: PlayerHandle, deltaV: THREE.Vector3, tumbleSec?: number): void;
  /** When any player touches this collider, call cb (rate-limited per player, 0.3 s). */
  onPlayerContact(collider: RAPIER.Collider, cb: (p: PlayerHandle, contactNormal: THREE.Vector3) => void): void;
  playerFromCollider(c: RAPIER.Collider): PlayerHandle | null;
  /** Register an object players can pick up with GRAB (e.g. presents). */
  addGrabbable(g: Grabbable): void;
  removeGrabbable(g: Grabbable): void;
}

export interface Grabbable {
  object: THREE.Object3D;
  /** Body to disable while carried (re-enabled on drop/throw), if any. */
  body?: RAPIER.RigidBody;
  /** Grab range from player centre, default 1.2 m. */
  radius?: number;
  onPickup?(p: PlayerHandle): void;
  /** Called when dropped (grab released, tumbled, or stolen). */
  onDrop?(p: PlayerHandle): void;
}

export interface PlayerHandle {
  readonly id: PlayerId;
  readonly profile: PlayerProfile;
  readonly isBot: boolean;
  readonly body: RAPIER.RigidBody;
  /** Feet position (world), updated every fixed step. Do not mutate. */
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  readonly grounded: boolean;
  readonly motor: MotorState;
  readonly status: PlayerRoundStatus;
  readonly team: Team | null;
  readonly input: Readonly<InputState>;
  /** Currently carried grabbable, if any. */
  readonly carrying: Grabbable | null;
  teleport(position: THREE.Vector3, yaw?: number): void;
  /** Respawn location for races. Core sets the spawn point as initial checkpoint. */
  setCheckpoint(position: THREE.Vector3, yaw?: number): void;
  /** Force-drop whatever is carried. */
  drop(): void;
  /** Movement multiplier (1 = normal). E.g. 0.75 while carrying a heavy present. */
  setSpeedMultiplier(m: number): void;
}

export interface RoundFx {
  /** Camera shake, intensity 0..1. */
  shake(intensity: number, durationSec: number): void;
  haptic(player: PlayerHandle, pattern: number[]): void;
  /** Big caption on the TV, e.g. "HALFWAY!" or "Ice is cracking!". */
  announce(text: string, durationSec?: number): void;
  /** Little floating label above a player, e.g. "+1". */
  floatText(player: PlayerHandle, text: string, color?: string): void;
}

export interface RoundContext {
  scene: THREE.Scene;
  /** Parent everything you create under `root`; core disposes it after the round. */
  root: THREE.Group;
  world: RAPIER.World;
  RAPIER: typeof RAPIER;
  physics: PhysicsHelpers;
  art: ArtKit;
  audio: AudioKit;
  fx: RoundFx;
  /** Active players in this round (in elimination formats, only the qualified ones). */
  players: readonly PlayerHandle[];
  /** Filled for kind === 'team', otherwise empty. Core assigns balanced teams. */
  teams: readonly Team[];
  /** Seeded RNG — use this instead of Math.random for layout so replays/screenshots match. */
  rng(): number;
  /** Seconds since start() (0 before). */
  readonly elapsed: number;
  /** Chase rounds (camera.mode === 'chase'): live scroll state; null otherwise. `progress` = rail
   *  distance of the camera focus, `catchLine` = progress - catchDistance (players behind it are
   *  out). `railPoint(d)` = world point at rail distance d (clamped). Add-only. */
  readonly chase: {
    readonly progress: number;
    readonly catchLine: number;
    railPoint(distance: number, target?: THREE.Vector3): THREE.Vector3;
  } | null;

  // ---- results -----------------------------------------------------------
  /** Race/final: player reached the goal. Core records finishing order and removes them from play. */
  finish(player: PlayerHandle): void;
  /** Survival: player is out. Core records elimination order. */
  eliminate(player: PlayerHandle): void;
  /** Team or score rounds. */
  addScore(target: PlayerHandle | Team, points: number): void;
  /** End the round now (core then computes placement from finish/eliminate/score data). */
  endRound(): void;
}
