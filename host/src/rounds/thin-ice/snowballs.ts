// Snowmen on the shore that lob snowballs at whoever is still on the ice.
// Each ball is a normal dynamic body (CCD on, so it never tunnels through a thin floe) and a
// contact callback that knocks the player over via physics.hit.
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { PhysicsHelpers, PlayerHandle } from '../types';

export interface Snowman {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly object: THREE.Object3D;
}

interface Ball {
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
  life: number;
}

export interface SnowballDeps {
  RAPIER: typeof RAPIER;
  physics: PhysicsHelpers;
  root: THREE.Group;
  rng: () => number;
  snowMaterial: THREE.Material;
  hit(p: PlayerHandle, deltaV: THREE.Vector3, tumbleSec?: number): void;
  onLaunch(from: THREE.Vector3): void;
  onImpact(at: THREE.Vector3): void;
}

const G = 22; // matches player gravity
const MAX_BALLS = 5;

export class Snowballers {
  readonly men: Snowman[] = [];
  private readonly balls: Ball[] = [];
  private readonly geo = new THREE.SphereGeometry(0.42, 14, 10);
  private cooldown = 0;
  private next = 0;

  constructor(private readonly deps: SnowballDeps) {}

  addSnowman(x: number, y: number, z: number, object: THREE.Object3D) {
    this.men.push({ x, y, z, object });
  }

  /**
   * Launch one snowball at `target`. Flight time is derived from the distance, then the velocity
   * is solved so the arc lands on the target (a flat lob, easy to read on screen).
   */
  private launch(target: THREE.Vector3, man: Snowman, leadX = 0, leadZ = 0) {
    const deps = this.deps;
    const from = new THREE.Vector3(man.x, man.y + 1.9, man.z);
    const aim = target.clone().add(new THREE.Vector3((deps.rng() - 0.5) * 1.1 + leadX, 0, (deps.rng() - 0.5) * 1.1 + leadZ));
    const dist = Math.hypot(aim.x - from.x, aim.z - from.z);
    const t = THREE.MathUtils.clamp(dist / 13, 0.85, 1.65);
    const v = new THREE.Vector3((aim.x - from.x) / t, (aim.y - from.y) / t + 0.5 * G * t, (aim.z - from.z) / t);

    const mesh = new THREE.Mesh(this.geo, deps.snowMaterial);
    mesh.castShadow = true;
    mesh.position.copy(from);
    deps.root.add(mesh);
    const body = deps.physics.addDynamic(mesh, [deps.RAPIER.ColliderDesc.ball(0.42).setRestitution(0.15)], {
      mass: 4,
      ccd: true,
      linearDamping: 0,
      angularDamping: 0.1,
    });
    body.setLinvel({ x: v.x, y: v.y, z: v.z }, true);
    const ball: Ball = { mesh, body, life: 6 };
    this.balls.push(ball);

    const collider = body.collider(0);
    deps.physics.onPlayerContact(collider, (p, normal) => {
      if (!this.balls.includes(ball)) return;
      const push = new THREE.Vector3(normal.x, 0, normal.z);
      if (push.lengthSq() < 1e-4) push.set(0, 0, 1);
      push.normalize().multiplyScalar(6.5);
      push.y = 4.2;
      deps.hit(p, push, 0.85);
      deps.onImpact(mesh.position.clone());
      this.remove(ball);
    });
    deps.onLaunch(from);
  }

  private remove(ball: Ball) {
    const i = this.balls.indexOf(ball);
    if (i < 0) return;
    this.balls.splice(i, 1);
    this.deps.physics.removeBody(ball.body);
    ball.mesh.removeFromParent();
  }

  update(dt: number, time: number, players: readonly PlayerHandle[]) {
    // Clear out spent balls.
    for (const b of [...this.balls]) {
      b.life -= dt;
      if (b.life <= 0 || b.mesh.position.y < -2.3) {
        if (b.mesh.position.y < -2.3) this.deps.onImpact(b.mesh.position.clone());
        this.remove(b);
      }
    }
    if (!this.men.length) return;
    this.cooldown -= dt;
    if (this.cooldown > 0) return;
    const alive = players.filter((p) => p.status === 'playing');
    if (!alive.length) return;

    // Aim at someone on the ice; campers near the island get extra attention.
    let target: PlayerHandle | null = null;
    if (this.deps.rng() < 0.45) {
      const campers = alive.filter((p) => Math.hypot(p.position.x, p.position.z) < 4.2);
      if (campers.length) target = campers[Math.floor(this.deps.rng() * campers.length)];
    }
    if (!target) target = alive[Math.floor(this.deps.rng() * alive.length)];

    if (this.balls.length < MAX_BALLS) {
      const man = this.men[this.next % this.men.length];
      this.next++;
      this.launch(target.position.clone(), man, target.velocity.x * 0.22, target.velocity.z * 0.22);
    }
    this.cooldown = 2.6 - Math.min(1.1, alive.length * 0.09) + this.deps.rng() * 0.5;
    void time;
  }

  dispose() {
    for (const b of [...this.balls]) this.remove(b);
    this.geo.dispose();
  }
}
