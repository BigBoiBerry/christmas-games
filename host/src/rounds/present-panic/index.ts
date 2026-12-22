// PRESENT PANIC — team round in a night-time village square.
// A sleigh crosses the sky dropping wrapped presents. GRAB one (carrying slows you), run it to
// your team's giant sack. DIVE into a carrier to knock it loose, GRAB a carrier to steal it.
// Golden presents are worth 3; the last 25 s are DOUBLE TIME (x2 points, heavier drops).
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Grabbable, PlayerHandle, RoundContext, RoundDefinition, RoundInstance, SpawnPoint, Team } from '../types';
import { makePresentGeometry, makeSack, makeSleigh, type SackModel } from './models';
import { HX, HZ, buildScenery } from './scenery';
import { V, hash01 } from './util';

// ---- tuning --------------------------------------------------------------------------------
const TIME_LIMIT = 100;
const DOUBLE_TIME_AT = 75; // last 25 s: keeps the comeback window a similar share of the round
const POOL = 22; // presents ever allocated
const MAX_ACTIVE = 20; // presents alive at once (free + carried)
const GOLD_CHANCE = 0.12;
const MAX_GOLD = 2;
const SIZE = 0.56;
const GOLD_SIZE = 0.74;
// Eased after the Dec 22 playtest (old values in brackets): carrying slows you less (0.75 / 0.68),
// presents are easier to grab (1.45 m reach), the delivery ring is bigger (2.15 m) and bots
// hunt enemy carriers less often.
const CARRY_SPEED = 0.84;
const GOLD_CARRY_SPEED = 0.76;
const GRAB_RADIUS = 1.7;
const DELIVER_RADIUS = 2.5; // from sack centre, horizontal
const SLEIGH_Y = 5.6;
const SLEIGH_SPEED = 13;
const SLEIGH_SCALE = 1.35;
const GRAV = 22;
const LIN_DAMP = 0.25; // present linear damping (used to predict landings)

const WRAPS: [string, string][] = [
  ['#e63946', '#ffffff'],
  ['#2a9d8f', '#ffe08a'],
  ['#3a86ff', '#ffffff'],
  ['#ff9f1c', '#2b2b4a'],
  ['#9b5de5', '#ffe08a'],
  ['#f15bb5', '#ffffff'],
];

type ItemState = 'idle' | 'free' | 'carried' | 'delivering';

interface Item {
  idx: number;
  group: THREE.Group;
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  grab: Grabbable;
  state: ItemState;
  gold: boolean;
  value: number;
  carrier: PlayerHandle | null;
  lastTeam: Team | null;
  showIn: number;
  dropBy: PlayerHandle | null;
  dropAt: number;
  forced: boolean;
  anim: { t: number; from: THREE.Vector3; to: THREE.Vector3; sack: SackView } | null;
}

interface SackView {
  team: Team;
  pos: THREE.Vector3;
  model: SackModel;
  sprite: THREE.Sprite;
  tex: THREE.CanvasTexture;
  canvas: HTMLCanvasElement;
  ring: THREE.Mesh;
  drawn: number;
  drawnDouble: boolean;
  squash: number;
}

interface Marker {
  mesh: THREE.Mesh;
  t: number;
  life: number;
  gold: boolean;
}

function sackPositions(n: number): [number, number][] {
  if (n <= 2) return [[-10.4, 0.5], [10.4, 0.5]];
  if (n === 3) return [[-8.8, 2.8], [8.8, 2.8], [0, -8]];
  return [[-9, 3], [9, 3], [-4.5, -8], [4.5, -8]];
}

async function build(ctx: RoundContext): Promise<RoundInstance> {
  const R = ctx.RAPIER;
  const { art, root, physics, fx, audio } = ctx;
  const rnd = ctx.rng;
  const owned: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(o: T): T => (owned.push(o), o);

  const scenery = await buildScenery(ctx);

  // ---- teams, sacks --------------------------------------------------------------------------------
  const teams = ctx.teams.length ? [...ctx.teams] : [];
  const nTeams = Math.max(2, teams.length);
  const spots = sackPositions(nTeams);
  const sacks: SackView[] = [];
  const sackByTeam = new Map<Team, SackView>();
  const ringGeo = new THREE.RingGeometry(DELIVER_RADIUS - 0.18, DELIVER_RADIUS, 48);
  ringGeo.rotateX(-Math.PI / 2);
  const discGeo = new THREE.CircleGeometry(DELIVER_RADIUS, 40);
  discGeo.rotateX(-Math.PI / 2);
  const beamGeo = new THREE.CylinderGeometry(0.95, 1.05, 4.6, 20, 1, true);
  const teamViews = teams.length ? teams : (Array.from({ length: nTeams }, (_, i) => ({ id: i, name: `Team ${i + 1}`, color: ['#e63946', '#3a86ff', '#2b9348', '#f4b400'][i], players: [], score: 0 })) as Team[]);
  teamViews.forEach((team, i) => {
    const [sx, sz] = spots[i % spots.length];
    const model = makeSack(art, team.color);
    model.group.position.set(sx, 0, sz);
    root.add(model.group);
    // team-colour floor disc + ring
    const discMat = own(new THREE.MeshBasicMaterial({ color: team.color, transparent: true, opacity: 0.28, depthWrite: false }));
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.set(sx, 0.09, sz);
    disc.renderOrder = 1;
    root.add(disc);
    const ringMat = own(new THREE.MeshBasicMaterial({ color: new THREE.Color(team.color).multiplyScalar(1.5), transparent: true, opacity: 0.9, depthWrite: false }));
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(sx, 0.1, sz);
    ring.renderOrder = 2;
    root.add(ring);
    const beamMat = own(new THREE.MeshBasicMaterial({ color: new THREE.Color(team.color).multiplyScalar(1.3), transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(sx, 2.3, sz);
    root.add(beam);
    // score sprite
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const tex = own(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false })));
    sprite.scale.set(4.4, 2.2, 1);
    sprite.renderOrder = 10; // always readable, even when the sleigh flies past
    sprite.position.set(sx, 4.5, sz);
    root.add(sprite);
    // solid ball collider so players can't walk through the sack
    physics.addStatic(R.ColliderDesc.ball(1.0).setFriction(0.3), { position: V(sx, 1.0, sz) });
    const view: SackView = { team, pos: V(sx, 0, sz), model, sprite, tex, canvas, ring, drawn: -1, drawnDouble: false, squash: 0 };
    sacks.push(view);
    sackByTeam.set(team, view);
  });

  let double = false;
  const drawSack = (s: SackView) => {
    const c = s.canvas.getContext('2d')!;
    c.clearRect(0, 0, 512, 256);
    const col = s.team.color;
    c.fillStyle = 'rgba(20,16,40,0.78)';
    roundRect(c, 14, 14, 484, 228, 44);
    c.fill();
    c.lineWidth = 12;
    c.strokeStyle = col;
    c.stroke();
    c.fillStyle = col;
    c.font = '800 54px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(s.team.name.replace('Team ', '').toUpperCase(), 256, 72);
    c.fillStyle = '#fff';
    c.font = '900 118px system-ui, sans-serif';
    c.fillText(String(s.team.score), 256, 158);
    if (double) {
      c.fillStyle = '#ffd166';
      c.font = '900 52px system-ui, sans-serif';
      c.textAlign = 'right';
      c.fillText('x2', 470, 200);
    }
    s.tex.needsUpdate = true;
    s.drawn = s.team.score;
    s.drawnDouble = double;
  };
  sacks.forEach(drawSack);

  // ---- presents (pooled) ------------------------------------------------------------------------
  const presentGeo = own(makePresentGeometry());
  const wrapMats = WRAPS.map(([w, r]) => art.giftWrap(w, r));
  const ribbonMats = WRAPS.map(([, r]) => art.material('icing', { color: r }));
  const goldMats: THREE.Material[] = [art.material('gold'), art.material('red-plastic')];
  const items: Item[] = [];
  const itemByGrab = new Map<Grabbable, Item>();
  const goldBeams: THREE.Mesh[] = [];
  const goldBeamMat = own(new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd24a').multiplyScalar(1.4), transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  const goldBeamGeo = own(new THREE.CylinderGeometry(0.35, 0.5, 9, 12, 1, true));
  for (let i = 0; i < MAX_GOLD; i++) {
    const m = new THREE.Mesh(goldBeamGeo, goldBeamMat);
    m.visible = false;
    root.add(m);
    goldBeams.push(m);
  }

  let now = 0;
  const _v = new THREE.Vector3();
  const stat = { delivered: new Map<string, number>(), pts: new Map<string, number>(), tackles: 0, steals: 0, drops: 0, goldDelivered: 0, active: 0, maxActive: 0 };

  const onPickup = (it: Item, p: PlayerHandle) => {
    // Steal: dropped by someone else in this very step.
    if (it.dropBy && it.dropBy !== p && it.dropAt === now) {
      stat.steals++;
      fx.floatText(p, 'Stolen!', '#7cd6ff');
      fx.haptic(it.dropBy, [60, 30, 60]);
      fx.shake(0.12, 0.2);
    }
    it.dropBy = null;
    it.state = 'carried';
    it.carrier = p;
    it.lastTeam = p.team;
    p.setSpeedMultiplier(it.gold ? GOLD_CARRY_SPEED : CARRY_SPEED);
    if (it.gold) audio.play('checkpoint', { volume: 0.7, rate: 1.3 });
  };
  const onDrop = (it: Item, p: PlayerHandle) => {
    p.setSpeedMultiplier(1);
    if (it.state === 'delivering') return;
    it.state = 'free';
    it.carrier = null;
    it.dropBy = p;
    it.dropAt = now;
    it.forced = !!p.input.grab; // still holding GRAB → it was taken from them (tackle / steal)
    // A little pop so it's easy to see and re-grab.
    if (it.forced) {
      const lv = it.body.linvel();
      it.body.setLinvel({ x: lv.x + (rnd() - 0.5) * 3, y: lv.y + 3.2, z: lv.z + (rnd() - 0.5) * 3 }, true);
      it.body.setAngvel({ x: (rnd() - 0.5) * 12, y: (rnd() - 0.5) * 12, z: (rnd() - 0.5) * 12 }, true);
    }
  };

  for (let i = 0; i < POOL; i++) {
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(presentGeo, [wrapMats[0], ribbonMats[0]]);
    mesh.castShadow = true;
    mesh.scale.setScalar(SIZE);
    group.add(mesh);
    group.visible = false;
    group.position.set(0, -40, 0);
    root.add(group);
    const half = SIZE / 2;
    const cd = R.ColliderDesc.cuboid(half, half, half).setFriction(0.7).setRestitution(0.5).setRestitutionCombineRule(R.CoefficientCombineRule.Max);
    const body = physics.addDynamic(group, [cd], { mass: 3, linearDamping: LIN_DAMP, angularDamping: 0.9 });
    const collider = body.collider(0);
    body.setEnabled(false);
    const it: Item = {
      idx: i, group, mesh, body, collider,
      grab: null as unknown as Grabbable,
      state: 'idle', gold: false, value: 1, carrier: null, lastTeam: null, showIn: 0,
      dropBy: null, dropAt: -1, forced: false, anim: null,
    };
    it.grab = { object: group, body, radius: GRAB_RADIUS, onPickup: (p) => onPickup(it, p), onDrop: (p) => onDrop(it, p) };
    itemByGrab.set(it.grab, it);
    items.push(it);
  }

  const activeCount = () => {
    let n = 0;
    for (const it of items) if (it.state === 'free' || it.state === 'carried') n++;
    return n;
  };
  const goldCount = () => items.filter((i) => i.gold && i.state !== 'idle').length;

  const spawnPresent = (gold: boolean, x: number, y: number, z: number, vx: number, vy: number, vz: number): Item | null => {
    const it = items.find((i) => i.state === 'idle');
    if (!it) return null;
    it.gold = gold;
    it.value = gold ? 3 : 1;
    const size = gold ? GOLD_SIZE : SIZE;
    if (gold) it.mesh.material = goldMats;
    else {
      const k = Math.floor(rnd() * WRAPS.length);
      it.mesh.material = [wrapMats[k], ribbonMats[k]];
    }
    it.mesh.scale.setScalar(size);
    it.collider.setHalfExtents({ x: size / 2, y: size / 2, z: size / 2 });
    it.body.setTranslation({ x, y, z }, true);
    it.body.setRotation(new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * 6, rnd() * 6, rnd() * 6)), true);
    it.body.setLinvel({ x: vx, y: vy, z: vz }, true);
    it.body.setAngvel({ x: (rnd() - 0.5) * 10, y: (rnd() - 0.5) * 10, z: (rnd() - 0.5) * 10 }, true);
    it.body.setEnabled(true);
    it.group.position.set(x, y, z);
    it.group.visible = false;
    it.showIn = 2;
    it.state = 'free';
    it.carrier = null;
    it.lastTeam = null;
    it.dropBy = null;
    it.anim = null;
    physics.addGrabbable(it.grab);
    stat.drops++;
    return it;
  };
  const park = (it: Item) => {
    physics.removeGrabbable(it.grab); // also force-drops any carrier (onDrop ignores 'delivering'/'idle')
    it.state = 'idle';
    it.body.setEnabled(false);
    it.group.visible = false;
    it.anim = null;
    it.carrier = null;
  };

  // ---- landing markers ---------------------------------------------------------------------------
  const markerGeo = new THREE.RingGeometry(0.55, 0.7, 28);
  markerGeo.rotateX(-Math.PI / 2);
  const markerMatN = own(new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffffff').multiplyScalar(1.2), transparent: true, opacity: 0.8, depthWrite: false }));
  const markerMatG = own(new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd24a').multiplyScalar(1.4), transparent: true, opacity: 0.9, depthWrite: false }));
  const markers: Marker[] = [];
  for (let i = 0; i < 12; i++) {
    const m = new THREE.Mesh(markerGeo, markerMatN);
    m.visible = false;
    m.renderOrder = 3;
    root.add(m);
    markers.push({ mesh: m, t: 0, life: 1, gold: false });
  }
  const showMarker = (x: number, z: number, life: number, gold: boolean) => {
    const mk = markers.find((m) => !m.mesh.visible);
    if (!mk) return;
    mk.t = 0;
    mk.life = life;
    mk.gold = gold;
    mk.mesh.material = gold ? markerMatG : markerMatN;
    mk.mesh.position.set(x, 0.11, z);
    mk.mesh.visible = true;
  };

  // ---- sleigh ------------------------------------------------------------------------------------------
  const sleigh = makeSleigh(art, wrapMats);
  sleigh.group.scale.setScalar(SLEIGH_SCALE);
  sleigh.group.visible = false;
  sleigh.group.position.set(-40, SLEIGH_Y, -4);
  root.add(sleigh.group);

  interface Pass { dir: 1 | -1; z: number; x: number; drops: number[]; next: number }
  let pass: Pass | null = null;
  let waitT = 0;
  let sleighVisX = -40;
  let started = false;
  let sparkleT = 0;
  const nPlayers = Math.max(1, ctx.players.length);

  const startPass = () => {
    const dir: 1 | -1 = rnd() < 0.5 ? 1 : -1;
    const k = Math.round(2.5 + nPlayers * 0.28) + (double ? 2 : 0);
    const drops: number[] = [];
    for (let i = 0; i < k; i++) {
      // Leave room for the forward throw (≈3 m) so presents land inside the square.
      const lo = -HX + 1.8 + (dir < 0 ? 3 : 0);
      const hi = HX - 1.8 - (dir > 0 ? 3 : 0);
      drops.push(lo + ((i + 0.5) / k) * (hi - lo) + (rnd() - 0.5) * 1.8);
    }
    drops.sort((a, b) => dir * (a - b));
    pass = { dir, z: -HZ + 1.2 + rnd() * 2, x: -dir * 30, drops, next: 0 };
    sleigh.group.visible = true;
    sleigh.group.rotation.y = dir === 1 ? 0 : Math.PI;
    sleighVisX = pass.x;
  };

  const dropFromSleigh = (p: Pass) => {
    if (activeCount() >= MAX_ACTIVE) return;
    const gold = goldCount() < MAX_GOLD && rnd() < GOLD_CHANCE;
    const y = SLEIGH_Y - 1.2;
    const vy = 1;
    // Fall time with linear damping ≈ ballistic time; solve landing spot, then aim vz at a random target.
    const t = (vy + Math.sqrt(vy * vy + 2 * GRAV * (y - 0.3))) / GRAV;
    const damp = (1 - Math.exp(-LIN_DAMP * t)) / LIN_DAMP; // displacement factor: x = x0 + v0 * damp
    const targetZ = -HZ + 1.8 + rnd() * (HZ * 2 - 3.6);
    const vz = THREE.MathUtils.clamp((targetZ - p.z) / damp, -11, 11);
    const vx = p.dir * SLEIGH_SPEED * 0.25;
    const it = spawnPresent(gold, p.x, y, p.z, vx, vy, vz);
    if (!it) return;
    showMarker(p.x + vx * damp, p.z + vz * damp, t, gold);
    if (gold) fx.announce('A GOLDEN present!', 1.6);
  };

  // ---- delivery ------------------------------------------------------------------------------------------
  const deliver = (it: Item, p: PlayerHandle, sack: SackView) => {
    const pts = it.value * (double ? 2 : 1);
    it.state = 'delivering'; // before drop(): onDrop ignores it
    p.drop();
    it.body.setEnabled(false);
    physics.removeGrabbable(it.grab);
    it.group.visible = true;
    it.anim = { t: 0, from: it.group.position.clone(), to: sack.pos.clone().setY(2.2), sack };
    ctx.addScore(sack.team, pts);
    ctx.addScore(p, pts);
    stat.delivered.set(sack.team.name, (stat.delivered.get(sack.team.name) ?? 0) + 1);
    stat.pts.set(sack.team.name, (stat.pts.get(sack.team.name) ?? 0) + pts);
    if (it.gold) stat.goldDelivered++;
    audio.play('jingle', { volume: it.gold ? 0.9 : 0.6, rate: it.gold ? 1.25 : 1 });
    sack.squash = 1;
    _v.copy(sack.pos).setY(2.2);
    art.effects.sparkle(ctx.scene, _v);
    if (it.gold) {
      art.effects.confetti(ctx.scene, _v);
      fx.shake(0.18, 0.3);
    }
    fx.haptic(p, [40, 30, 40]);
  };

  // ---- fixed update ----------------------------------------------------------------------------------
  const pending: Item[] = [];
  let prevDouble = false;
  const checkTackles = () => {
    for (const it of pending) {
      const v = it.dropBy;
      it.dropBy = null;
      if (!v || it.state !== 'free') continue;
      it.forced = false;
      if (v.motor === 'tumbling') {
        stat.tackles++;
        // credit the nearest diver for the floating text
        let tackler: PlayerHandle | null = null;
        let bd = 3.2;
        for (const q of ctx.players) {
          if (q === v || q.motor !== 'diving' || (q.team && q.team === v.team)) continue;
          const d = q.position.distanceTo(v.position);
          if (d < bd) {
            bd = d;
            tackler = q;
          }
        }
        fx.floatText(v, 'Oof!', '#ff6b6b');
        if (tackler) fx.floatText(tackler, 'Tackle!', '#ffd166');
        fx.shake(0.15, 0.2);
        audio.play('bonk', { volume: 0.7 });
      }
    }
    pending.length = 0;
  };

  const instance: RoundInstance = {
    getSpawnPoints(count: number): SpawnPoint[] {
      const pts: SpawnPoint[] = [];
      const slotCount = new Map<Team, number>();
      for (let i = 0; i < count; i++) {
        const pl = ctx.players[i];
        const team = pl?.team ?? null;
        let ti = team ? teamViews.indexOf(team) : i % nTeams;
        if (ti < 0) ti = i % nTeams;
        const sack = sacks[ti % sacks.length];
        const k = team ? (team.players.indexOf(pl as never) >= 0 ? team.players.indexOf(pl as never) : (slotCount.get(team) ?? 0)) : Math.floor(i / nTeams);
        if (team) slotCount.set(team, (slotCount.get(team) ?? 0) + 1);
        // Cluster on the field side of the sack, 2 per row.
        const u = V(-sack.pos.x, 0, -sack.pos.z + 0.01).normalize();
        const v = V(-u.z, 0, u.x);
        const row = Math.floor(k / 2);
        const col = k % 2;
        const pos = sack.pos.clone().addScaledVector(u, 3.4 + row * 1.7).addScaledVector(v, (col - 0.5) * 1.9 + (row % 2) * 0.35);
        pos.y = 0.02;
        pts.push({ position: pos, yaw: Math.PI }); // face the camera (+Z)
      }
      return pts;
    },
    camera: {
      // Fixed wide shot (user request 2026-12-21): the whole square is always visible.
      mode: 'fixed',
      position: V(0, 24, 23),
      lookAt: V(0, 0, 0.6),
      fov: 46,
    },
    killY: -10,
    introFlyover: [V(-22, 17, -22), V(-9, 10, -10), V(8, 8, -6), V(18, 12, 6), V(0, 15, 17.5)],
    botSpeed: 0.72, // user: bots were far too fast in Present Panic
    botTarget(p) {
      return botTarget(p);
    },
    start() {
      started = true;
      waitT = 0;
      // A few starter presents already on the square so the action begins at GO.
      for (let i = 0; i < 4 + Math.floor(nPlayers / 4); i++) {
        const a = (i / (4 + Math.floor(nPlayers / 4))) * Math.PI * 2 + rnd();
        const r = 2.5 + rnd() * 4;
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r * 0.7;
        spawnPresent(false, x, 4 + rnd() * 3, z, 0, 0, 0);
      }
    },
    fixedUpdate(dt, time) {
      now = time;
      if (pending.length) checkTackles();
      // Double time.
      if (!double && time >= DOUBLE_TIME_AT) {
        double = true;
      }
      if (double && !prevDouble) {
        prevDouble = true;
        fx.announce('DOUBLE TIME! Points x2!', 2.4);
        audio.play('fanfare', { volume: 0.7 });
        fx.shake(0.2, 0.4);
        waitT = Math.min(waitT, 0.5);
      }
      // Sleigh.
      if (started) {
        if (pass) {
          pass.x += pass.dir * SLEIGH_SPEED * dt;
          while (pass.next < pass.drops.length && pass.dir * (pass.x - pass.drops[pass.next]) >= 0) {
            dropFromSleigh(pass);
            pass.next++;
          }
          if (Math.abs(pass.x) > 34) {
            pass = null;
            sleigh.group.visible = false;
            waitT = double ? 0.9 : 1.9 + rnd() * 1.0;
          }
        } else {
          waitT -= dt;
          if (waitT <= 0) startPass();
        }
      }
      // Presents.
      stat.active = 0;
      for (const it of items) {
        if (it.state === 'idle') continue;
        if (it.showIn > 0 && --it.showIn === 0) it.group.visible = true;
        if (it.state === 'free') {
          stat.active++;
          const t = it.body.translation();
          if (t.y < -3 || Math.abs(t.x) > HX + 2 || Math.abs(t.z) > HZ + 2) {
            it.body.setTranslation({ x: THREE.MathUtils.clamp(t.x, -HX + 2, HX - 2) * 0.4, y: 6, z: THREE.MathUtils.clamp(t.z, -HZ + 2, HZ - 2) * 0.4 }, true);
            it.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          }
          if (it.dropBy && it.dropAt !== time) {
            if (it.forced) pending.push(it);
            else it.dropBy = null;
          }
        } else if (it.state === 'carried') {
          stat.active++;
          if (!it.carrier || it.carrier.carrying !== it.grab) {
            it.state = 'free';
            it.carrier = null;
          }
        }
      }
      if (stat.active > stat.maxActive) stat.maxActive = stat.active;
      // Deliveries.
      for (const p of ctx.players) {
        const c = p.carrying;
        if (!c || !p.team || p.status !== 'playing') continue;
        const it = itemByGrab.get(c);
        if (!it) continue;
        const sack = sackByTeam.get(p.team);
        if (!sack) continue;
        const dx = p.position.x - sack.pos.x;
        const dz = p.position.z - sack.pos.z;
        if (dx * dx + dz * dz < DELIVER_RADIUS * DELIVER_RADIUS) deliver(it, p, sack);
      }
    },
    update(dt, time) {
      scenery.update(dt, time);
      art.effects.update(dt);
      // Sleigh visuals.
      if (pass) {
        sleighVisX += pass.dir * SLEIGH_SPEED * dt;
        sleighVisX += (pass.x - sleighVisX) * 0.2;
        const g = sleigh.group;
        g.position.set(sleighVisX, SLEIGH_Y + Math.sin(time * 3.2) * 0.35, pass.z);
        g.rotation.z = Math.sin(time * 3.2 + 1) * 0.05 + 0.04;
        sparkleT -= dt;
        if (sparkleT <= 0) {
          sparkleT = 0.22;
          _v.set(sleighVisX - pass.dir * 3 * SLEIGH_SCALE, SLEIGH_Y, pass.z);
          art.effects.sparkle(ctx.scene, _v);
        }
      }
      // Markers.
      for (const m of markers) {
        if (!m.mesh.visible) continue;
        m.t += dt;
        const k = m.t / m.life;
        if (k >= 1.05) {
          m.mesh.visible = false;
          continue;
        }
        const s = 2.2 - Math.min(1, k) * 1.4 + Math.sin(time * 18) * 0.05;
        m.mesh.scale.set(s, 1, s);
      }
      // Delivery arcs, gold beams.
      let gb = 0;
      for (const it of items) {
        if (it.anim) {
          const a = it.anim;
          a.t += dt / 0.4;
          const k = Math.min(1, a.t);
          it.group.position.lerpVectors(a.from, a.to, k);
          it.group.position.y += Math.sin(k * Math.PI) * 1.4;
          it.group.rotation.y += dt * 9;
          it.group.scale.setScalar(1 - k * 0.7);
          if (k >= 1) {
            it.group.scale.setScalar(1);
            park(it);
          }
        }
        if (it.gold && it.state === 'free' && gb < goldBeams.length) {
          const b = goldBeams[gb++];
          b.visible = true;
          const t = it.body.translation();
          b.position.set(t.x, 4.5, t.z);
        }
      }
      for (; gb < goldBeams.length; gb++) goldBeams[gb].visible = false;
      // Sacks.
      for (const s of sacks) {
        if (s.drawn !== s.team.score || s.drawnDouble !== double) drawSack(s);
        s.squash = Math.max(0, s.squash - dt * 3.2);
        const k = Math.sin(s.squash * Math.PI * 2.2) * s.squash * 0.18;
        s.model.body.scale.set(1 + k, 1 - k * 1.2, 1 + k);
        s.ring.scale.setScalar(1 + Math.sin(time * 3 + s.team.id) * 0.015);
        s.sprite.position.y = 4.5 + Math.sin(time * 2 + s.team.id) * 0.08;
      }
    },
    dispose() {
      scenery.dispose();
      for (const o of owned) o.dispose();
      for (const s of sacks) s.tex.dispose();
      markerGeo.dispose();
      ringGeo.dispose();
      discGeo.dispose();
      beamGeo.dispose();
      delete (globalThis as { __presentPanic?: unknown }).__presentPanic;
    },
  };

  // ---- bots ------------------------------------------------------------------------------------------------
  const botVec = new Map<string, THREE.Vector3>();
  const claims = new Map<string, { item: Item; d: number; t: number }>();
  const hunts = new Map<string, { until: number; roll: number; hunting: boolean }>();
  const _p = new THREE.Vector3();
  const botTarget = (p: PlayerHandle): THREE.Vector3 | null => {
    let out = botVec.get(p.id);
    if (!out) botVec.set(p.id, (out = new THREE.Vector3()));
    const sack = p.team ? sackByTeam.get(p.team) : undefined;
    if (p.carrying && itemByGrab.has(p.carrying)) {
      if (sack) return out.copy(sack.pos);
      return null;
    }
    const aggro = hash01(p.id + 'a');
    // Sometimes hunt an enemy carrier.
    let h = hunts.get(p.id);
    if (!h) hunts.set(p.id, (h = { until: 0, roll: 0, hunting: false }));
    if (now >= h.until) {
      h.until = now + 1.5 + rnd() * 1.5;
      h.hunting = rnd() < 0.08 + aggro * 0.17;
    }
    if (h.hunting) {
      let best: PlayerHandle | null = null;
      let bd = 11;
      for (const q of ctx.players) {
        if (q === p || !q.carrying || !itemByGrab.has(q.carrying) || (q.team && q.team === p.team)) continue;
        const d = q.position.distanceTo(p.position);
        if (d < bd) {
          bd = d;
          best = q;
        }
      }
      if (best) return out.copy(best.position);
    }
    // Nearest unclaimed free present.
    let bestItem: Item | null = null;
    let bs = Infinity;
    for (const it of items) {
      if (it.state !== 'free') continue;
      const t = it.body.translation();
      if (t.y > 3) continue; // still in the air, wait for it to land
      _p.set(t.x, 0, t.z);
      let score = Math.hypot(_p.x - p.position.x, _p.z - p.position.z) - (it.gold ? 5 : 0);
      for (const [id, c] of claims) {
        if (id !== p.id && c.item === it && now - c.t < 0.5 && c.d < score) score += 9;
      }
      if (score < bs) {
        bs = score;
        bestItem = it;
      }
    }
    if (bestItem) {
      const t = bestItem.body.translation();
      claims.set(p.id, { item: bestItem, d: bs, t: now });
      return out.set(t.x, 0, t.z);
    }
    claims.delete(p.id);
    return null;
  };

  (globalThis as { __presentPanic?: unknown }).__presentPanic = {
    stat,
    teams: () => teamViews.map((t) => ({ name: t.name, score: t.score })),
    get double() {
      return double;
    },
  };

  return instance;
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

const presentPanic: RoundDefinition = {
  id: 'present-panic',
  title: 'Present Panic',
  kind: 'team',
  place: 'Grimstad town square',
  tagline: 'The sleigh is dropping presents — get them to your sack before the other team does!',
  howTo: 'GRAB a present and run it to your team’s sack. DIVE into carriers to knock presents loose. Gold = 3 points!',
  environment: 'white-town',
  props: ['red-cabin', 'white-house', 'pharmacy-house', 'julenek', 'nisse', 'lantern', 'flag-garland', 'birch-tree'],
  timeLimitSec: TIME_LIMIT,
  teamCount: (n) => (n >= 9 ? 3 : 2),
  create: (ctx) => build(ctx),
};

export default presentPanic;
