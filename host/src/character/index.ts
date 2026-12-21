// Chibi player character: big round head wearing the player's cartoon face, chunky knitted
// Christmas sweater in the player's colour, scarf, mittens, boots and a festive hat.
//
// Draw calls: body+outfit+hat = 1 skinned mesh, head = 1 mesh (both cast shadows).
// Optional while active: crown (1), FX sprites (1). See README in this folder.
import * as THREE from 'three';
import type { AvatarRef } from '../../../shared/protocol';
import { Animator, CH, EMOTE_DURATION } from './anim';
import { acquireFace, createFallbackFace, releaseFace, type FaceAsset, type FallbackFace } from './face';
import { CharacterFX } from './fx';
import { headShapeFor } from './headshape';
import {
  ARM_LOWER,
  ARM_UPPER,
  B,
  BONE_COUNT,
  HAT_TYPES,
  HEAD_CENTER_Y,
  HEAD_R,
  NECK_Y,
  acquireCharacterGeometry,
  buildCrownGeometry,
  buildHeadGeometry,
  releaseCharacterGeometry,
  shared,
  type CharacterGeometry,
  type HatType,
} from './geometry';
import { DESIGN_COUNT, createBodyMaterial, createHeadMaterial, crownMaterial, releaseBodyMaterial, type BodyUniforms, type HeadUniforms } from './materials';
import type { CharacterEmote, CharacterVisual, CharacterVisualOptions, CreateCharacterVisual, LocomotionSample } from './types';
import { Spring, clamp, hash32, outfitColors, pick, wrapAngle } from './util';

export { HAT_TYPES, type HatType } from './geometry';
export { EMOTE_DURATION } from './anim';

/** Deterministic hat for a player id (exported so UI / podium can match). */
export function hatForPlayer(id: string): HatType {
  return HAT_TYPES[pick(id, 'hat', HAT_TYPES.length)];
}

/** Dev/test overrides (showcase). Not part of the contract. */
export interface CharacterDevOptions {
  hat?: HatType;
  design?: number;
}

const headGeo = { high: shared(() => buildHeadGeometry('high')), low: shared(() => buildHeadGeometry('low')) };
const crownGeo = shared(buildCrownGeometry);


const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qi = new THREE.Quaternion();
const _e = new THREE.Euler();
const _up = new THREE.Vector3(0, 1, 0);
const _fwd = new THREE.Vector3(0, 0, 1);

class ChibiCharacter implements CharacterVisual {
  readonly object = new THREE.Group();
  readonly carrySocket = new THREE.Object3D();

  private readonly quality: 'low' | 'high';
  private readonly geo: CharacterGeometry;
  private readonly bones: THREE.Bone[] = [];
  private readonly rest: THREE.Vector3[] = [];
  private readonly skinned: THREE.SkinnedMesh;
  private readonly skeleton: THREE.Skeleton;
  private readonly head: THREE.Mesh;
  private readonly body: { material: THREE.MeshStandardMaterial; uniforms: BodyUniforms };
  private readonly headMat: { material: THREE.MeshStandardMaterial; uniforms: HeadUniforms };
  private readonly anim: Animator;
  private readonly fx = new CharacterFX();
  private crown: THREE.Mesh | null = null;
  private glbHead: THREE.Object3D | null = null;
  private glbUrl: string | null = null;

  // face state
  private faceUrl: string | null = null;
  private fallback: FallbackFace | null = null;
  private usingFallback = false;
  private palette: AvatarRef['palette'];
  private avatarToken = 0;
  /** set once the factory has handed the character to the game: later face swaps "pop". */
  revealed = false;
  private readonly id: string;

  // secondary motion
  private squash = new Spring(0, 260, 0.3);
  private headLagP = new Spring(0, 140, 0.32);
  private headLagR = new Spring(0, 140, 0.32);
  private hatMidP = new Spring(0, 90, 0.22);
  private hatMidR = new Spring(0, 90, 0.22);
  private hatTipP = new Spring(0, 70, 0.2);
  private hatTipR = new Spring(0, 70, 0.2);
  private scarfA = [new Spring(0, 60, 0.25), new Spring(0, 60, 0.25), new Spring(0, 50, 0.22), new Spring(0, 50, 0.22)];
  private scarfB = [new Spring(0, 70, 0.25), new Spring(0, 70, 0.25), new Spring(0, 60, 0.22), new Spring(0, 60, 0.22)];
  private headPop = new Spring(1, 180, 0.28);
  private crownPop = new Spring(0, 160, 0.35);
  private hatHide = new Spring(1, 200, 0.5);
  private flash = 0;
  // head shape fit (see headshape.ts)
  private headLift = 0;
  private hatFit = 1;
  private headTop = HEAD_R;

  // measurement
  private prevHead = new THREE.Vector3();
  private prevHeadVel = new THREE.Vector3();
  private headAcc = new THREE.Vector3();
  private prevVel = new THREE.Vector3();
  private accLocal = new THREE.Vector3();
  private prevYaw = 0;
  private yawRate = 0;
  private hasPrev = false;
  private time = 0;
  private camPos = new THREE.Vector3();
  private hasCam = false;
  private fxClock = 0;
  private decoGhost = 0;
  private decoGhostTarget = 0;
  private crowned = false;
  private ghostApplied = false;
  private disposed = false;

  constructor(opts: CharacterVisualOptions, dev?: CharacterDevOptions) {
    const { profile } = opts;
    this.quality = opts.quality;
    this.id = profile.id;
    const hat = dev?.hat ?? hatForPlayer(profile.id);
    this.geo = acquireCharacterGeometry(hat, this.quality);
    this.anim = new Animator(hash32(profile.id) % 1000);
    this.object.name = `character:${profile.id}`;

    // skeleton
    const { bonePos, parent } = this.geo;
    for (let i = 0; i < BONE_COUNT; i++) {
      const b = new THREE.Bone();
      b.name = Object.keys(B).find((k) => B[k as keyof typeof B] === i) ?? `b${i}`;
      const lp = parent[i] >= 0 ? bonePos[i].clone().sub(bonePos[parent[i]]) : bonePos[i].clone();
      b.position.copy(lp);
      this.rest.push(lp.clone());
      if (parent[i] >= 0) this.bones[parent[i]].add(b);
      this.bones.push(b);
    }
    const colors = outfitColors(profile.color, profile.id);
    const design = dev?.design ?? pick(profile.id, 'sweater', DESIGN_COUNT);
    this.body = createBodyMaterial(colors, design % DESIGN_COUNT, this.quality);
    this.skinned = new THREE.SkinnedMesh(this.geo.body, this.body.material);
    this.skinned.add(this.bones[0]);
    this.skeleton = new THREE.Skeleton(this.bones);
    this.object.add(this.skinned);
    this.object.updateMatrixWorld(true);
    this.skeleton.calculateInverses();
    this.skinned.bind(this.skeleton, new THREE.Matrix4());
    this.skinned.castShadow = true;
    this.skinned.receiveShadow = true;
    // generous fixed bounds (poses can stretch arms / lie down) — avoids per-frame recompute
    this.skinned.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.8, 0), 1.6);
    this.skinned.frustumCulled = true;

    // head
    this.headMat = createHeadMaterial();
    this.head = new THREE.Mesh(headGeo[this.quality].acquire(), this.headMat.material);
    this.head.position.set(0, HEAD_CENTER_Y - NECK_Y, 0);
    this.head.castShadow = true;
    this.head.receiveShadow = true;
    this.head.name = 'head';
    this.bones[B.head].add(this.head);
    // learn where the camera is (for "look at the TV" and emotes)
    this.head.onBeforeRender = (_r, _s, camera) => {
      if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera || (camera as THREE.OrthographicCamera).isOrthographicCamera) {
        this.camPos.setFromMatrixPosition(camera.matrixWorld);
        this.hasCam = true;
      }
    };

    this.carrySocket.name = 'carrySocket';
    this.carrySocket.position.set(0, 1.47, 0);
    this.object.add(this.carrySocket);
    this.object.add(this.fx.points);

    // always start with the procedural face so the head is never blank
    this.palette = profile.avatar.palette;
    this.fallback = createFallbackFace(this.id, profile.avatar, this.quality === 'high' ? 512 : 256);
    this.applyFace(this.fallback.open, true);
  }

  // -------------------------------------------------------------------------
  // Avatar / face

  async setAvatar(avatar: AvatarRef): Promise<void> {
    if (this.disposed) return;
    const token = ++this.avatarToken;
    this.palette = avatar.palette;
    const url = avatar.faceUrl && (avatar.status === 'ready' || avatar.status === 'none') ? avatar.faceUrl : null;

    // optional 3D head upgrade
    if (avatar.headModelUrl && avatar.status === 'ready' && avatar.headModelUrl !== this.glbUrl) {
      this.loadHeadModel(avatar.headModelUrl, token).catch((err) => console.warn('[character] head model failed', err));
    }

    if (url && url === this.faceUrl) return;
    if (url) {
      try {
        const asset = await acquireFace(url);
        if (token !== this.avatarToken || this.disposed) {
          releaseFace(url);
          return;
        }
        const prev = this.faceUrl;
        this.faceUrl = url;
        this.applyFace(asset, false);
        if (prev) releaseFace(prev);
        if (this.fallback) {
          this.fallback.dispose();
          this.fallback = null;
        }
        if (this.revealed) this.popFace();
        return;
      } catch (err) {
        console.warn('[character] face load failed', err);
        if (token !== this.avatarToken || this.disposed) return;
        if (this.faceUrl) return; // keep the previous good face
      }
    }
    // fallback (no face yet, failed, or load error)
    if (this.faceUrl) {
      releaseFace(this.faceUrl);
      this.faceUrl = null;
    }
    if (!this.fallback) this.fallback = createFallbackFace(this.id, avatar, this.quality === 'high' ? 512 : 256);
    this.applyFace(this.fallback.open, true);
  }

  private applyFace(f: FaceAsset, isFallback: boolean) {
    const u = this.headMat.uniforms;
    const a = f.analysis;
    const shape = headShapeFor(f, this.quality);
    this.head.geometry = shape.geometry;
    // keep the chin on the scarf and sit the hat on top of the hair
    this.headLift = Math.max(0, shape.bottom - HEAD_R) * 0.85;
    this.hatFit = clamp(shape.crown, 0.95, 1.35);
    this.headTop = shape.top + this.headLift;
    this.head.position.set(0, HEAD_CENTER_Y - NECK_Y + this.headLift, 0);
    u.uFace.value = f.texture;
    u.uEdge.value = f.edgeTexture;
    u.uFaceXf.value.set(a.cx, 1 - a.cy, shape.uvPerMetre, a.chin < 1 ? 1 - a.chin : 0);
    u.uHairLow.value = shape.hairLow;
    const hair = a.hair.clone();
    const skin = a.skin.clone();
    if (this.palette?.hair) hair.lerp(new THREE.Color(this.palette.hair), 0.3);
    if (this.palette?.skin) skin.lerp(new THREE.Color(this.palette.skin), 0.2);
    u.uHair.value.copy(hair);
    u.uSkin.value.copy(skin);
    this.usingFallback = isFallback;
  }

  private popFace() {
    this.headPop.x = 0.72;
    this.headPop.v = 6;
    this.flash = 1;
    this.headWorldInRoot(_v);
    this.fx.sparkleBurst(_v, 14, 0.42);
  }

  private async loadHeadModel(url: string, token: number) {
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().loadAsync(url);
    if (token !== this.avatarToken || this.disposed) {
      disposeObject(gltf.scene);
      return;
    }
    const obj = gltf.scene;
    const box = new THREE.Box3().setFromObject(obj);
    const h = Math.max(1e-3, box.max.y - box.min.y);
    const s = (HEAD_R * 2.08) / h;
    obj.scale.setScalar(s);
    obj.position.set(-((box.min.x + box.max.x) / 2) * s, -box.min.y * s - 0.02, -((box.min.z + box.max.z) / 2) * s);
    obj.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    if (this.glbHead) {
      this.bones[B.head].remove(this.glbHead);
      disposeObject(this.glbHead);
    }
    this.glbHead = obj;
    this.glbUrl = url;
    this.bones[B.head].add(obj);
    this.head.visible = false;
    // keep the camera hook alive on the replacement (hidden meshes don't get onBeforeRender)
    let hooked = false;
    obj.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !hooked) {
        o.onBeforeRender = this.head.onBeforeRender;
        hooked = true;
      }
    });
    if (this.revealed) this.popFace();
  }

  // -------------------------------------------------------------------------

  emote(e: CharacterEmote) {
    this.anim.emote(e);
  }
  stopEmote() {
    this.anim.stopEmote();
  }

  setDecoration(d: { crown?: boolean; teamColor?: string | null; ghost?: boolean }) {
    if (d.teamColor !== undefined) {
      const t = this.body.uniforms.uTeam.value;
      if (d.teamColor) {
        const c = new THREE.Color(d.teamColor);
        t.set(c.r, c.g, c.b, 1);
      } else t.w = 0;
    }
    if (d.ghost !== undefined) this.decoGhostTarget = d.ghost ? 1 : 0;
    if (d.crown !== undefined && d.crown !== this.crowned) {
      this.crowned = d.crown;
      if (d.crown) {
        if (!this.crown) {
          this.crown = new THREE.Mesh(crownGeo.acquire(), crownMaterial.acquire());
          this.crown.name = 'crown';
          this.crown.position.set(0.01, HEAD_CENTER_Y - NECK_Y + this.headLift + 0.225 + (this.headTop - this.headLift - HEAD_R) * 0.9, -0.02);
          this.crown.rotation.set(-0.16, 0, 0.12);
          this.crown.castShadow = false;
          this.bones[B.head].add(this.crown);
        }
        this.crown.visible = true;
        this.crownPop.x = 0;
        this.crownPop.v = 0;
        this.bones[B.head].updateMatrixWorld(true);
        this.headWorldInRoot(_v);
        _v.y += 0.32;
        this.fx.sparkleBurst(_v, 12, 0.3, ['#ffe28a', '#ffffff', '#ffd040']);
      }
    }
  }

  // -------------------------------------------------------------------------

  update(dtIn: number, s: LocomotionSample) {
    if (this.disposed) return;
    const dt = clamp(dtIn, 0, 0.1);
    if (dt <= 0) return;
    this.time += dt;
    const root = this.object;

    // --- derive local-space motion from the physics sample
    root.updateWorldMatrix(true, false);
    root.getWorldQuaternion(_q);
    _qi.copy(_q).invert();
    _v.copy(s.velocity).applyQuaternion(_qi);
    const vLocal = _v2.copy(_v);
    if (this.hasPrev) {
      _v.subVectors(s.velocity, this.prevVel).divideScalar(dt).applyQuaternion(_qi);
      _v.clampLength(0, 40);
      this.accLocal.lerp(_v, 1 - Math.exp(-8 * dt));
    }
    this.prevVel.copy(s.velocity);
    _v.copy(_fwd).applyQuaternion(_q);
    const yaw = Math.atan2(_v.x, _v.z);
    if (this.hasPrev) {
      const yr = clamp(wrapAngle(yaw - this.prevYaw) / dt, -12, 12);
      this.yawRate += (yr - this.yawRate) * (1 - Math.exp(-10 * dt));
    }
    this.prevYaw = yaw;
    _v.copy(_up).applyQuaternion(_q);
    const rootTilted = _v.y < 0.94;

    let camYaw: number | null = null;
    let camPitch = 0;
    if (this.hasCam) {
      root.getWorldPosition(_v);
      _v.subVectors(this.camPos, _v).applyQuaternion(_qi);
      camYaw = Math.atan2(_v.x, _v.z);
      camPitch = Math.atan2(_v.y - 1.1, Math.hypot(_v.x, _v.z));
    }

    // --- animate
    const p = this.anim.update({
      dt,
      state: s.state,
      grounded: s.grounded,
      carrying: s.carrying,
      vx: vLocal.x,
      vy: s.velocity.y,
      vz: vLocal.z,
      ax: this.accLocal.x,
      az: this.accLocal.z,
      yawRate: this.yawRate,
      jumped: s.jumped,
      landed: s.landed,
      rootTilted,
      camYaw,
      camPitch,
    });
    const ev = this.anim.events;
    if (ev.jumped) {
      this.squash.x = -0.16;
      this.squash.v = 7.5;
    }
    if (ev.landed > 0) {
      this.squash.x = -0.1 - 0.16 * ev.landed;
      this.squash.v = -1.5 * ev.landed;
      this.headLagP.v += 3 * ev.landed;
      if (ev.landed > 0.3) this.dustPuff(ev.landed);
    }
    if (ev.hop) {
      this.squash.v -= 2.5;
    }
    this.squash.step(0, dt);
    const headPop = this.headPop.step(1, dt);

    this.applyPose(p, headPop);

    // --- secondary motion from measured head acceleration
    root.updateMatrixWorld(true);
    this.bones[B.head].getWorldPosition(_v);
    if (this.hasPrev && _v.distanceTo(this.prevHead) < 1.5) {
      const vel = _v2.subVectors(_v, this.prevHead).divideScalar(dt);
      const acc = vel.clone().sub(this.prevHeadVel).divideScalar(dt).clampLength(0, 60);
      this.headAcc.lerp(acc, 1 - Math.exp(-25 * dt));
      this.prevHeadVel.copy(vel);
    } else this.prevHeadVel.set(0, 0, 0);
    this.prevHead.copy(_v);
    this.hasPrev = true;
    this.secondary(dt, p, Math.hypot(vLocal.x, vLocal.z));

    // --- carry socket follows the top of the head (position only)
    this.headWorldInRoot(_v);
    const hs = this.hatHide.x;
    this.carrySocket.position.set(_v.x * 0.8, _v.y + this.headTop - this.headLift + 0.07 * hs - 0.01, _v.z * 0.8);

    // --- FX
    this.updateFx(dt, s);

    // --- materials: ghost / flash / blink
    const ghost = Math.max(this.anim.ghost, (this.decoGhost += (this.decoGhostTarget - this.decoGhost) * (1 - Math.exp(-5 * dt))));
    this.applyGhost(ghost);
    this.flash = Math.max(0, this.flash - dt * 4);
    const fl = this.flash * this.flash;
    this.headMat.uniforms.uFlash.value = fl * 0.45;
    this.body.uniforms.uFlash.value = fl * 0.08;
    if (this.usingFallback && this.fallback) {
      const blink = this.anim.blinking || (ev.emoteFx?.kind === 'laugh' && Math.sin(this.time * 3) > -0.6);
      this.headMat.uniforms.uFace.value = blink ? this.fallback.blink : this.fallback.open.texture;
    }
  }

  private applyPose(p: Float32Array, headPop: number) {
    const b = this.bones;
    // root: rotation about a pivot (feet when standing, centre of mass when diving/tumbling)
    const sq = clamp(p[CH.squash] * (1 + this.squash.x), 0.55, 1.6);
    const root = b[B.root];
    _e.set(p[CH.rootPitch], p[CH.rootYaw], p[CH.rootRoll], 'YXZ');
    root.quaternion.setFromEuler(_e);
    const piv = _v.set(0, p[CH.pivotY], 0);
    const rp = _v2.copy(piv).applyQuaternion(root.quaternion);
    root.position.set(p[CH.rootX], p[CH.rootY], p[CH.rootZ]).add(piv).sub(rp);
    const inv = 1 / Math.sqrt(sq);
    root.scale.set(inv, sq, inv);

    b[B.hips].rotation.set(p[CH.hipsPitch], p[CH.hipsYaw], p[CH.hipsRoll], 'YXZ');
    b[B.spine].rotation.set(p[CH.spinePitch] * 0.5, p[CH.spineYaw] * 0.5, p[CH.spineRoll] * 0.5, 'YXZ');
    b[B.chest].rotation.set(p[CH.spinePitch] * 0.5, p[CH.spineYaw] * 0.5, p[CH.spineRoll] * 0.5, 'YXZ');
    b[B.head].rotation.set(p[CH.headPitch] + this.headLagP.x, p[CH.headYaw], p[CH.headRoll] + this.headLagR.x, 'YXZ');
    b[B.head].scale.setScalar(headPop);

    // arms (rubber hose: stretch moves elbow/hand along the limb)
    // carrying (hat squashed to 0.4): noodle arms reach round taller hair-shaped heads
    const carryW = clamp((1 - p[CH.hatScale]) / 0.6, 0, 1);
    const reach = 1 + carryW * Math.max(0, (this.headTop - this.headLift) / HEAD_R - 1) * 0.8;
    const arm = (sh: number, el: number, ha: number, side: 1 | -1, o: number, inCh: number) => {
      b[sh].rotation.set(-p[o], side * p[o + 2], side * p[o + 1], 'XYZ');
      b[el].rotation.set(-p[o + 3], 0, -side * p[inCh]);
      const st = p[o + 4] * reach;
      b[el].position.copy(this.rest[el]).multiplyScalar(st);
      b[ha].position.copy(this.rest[ha]).multiplyScalar(st);
    };
    arm(B.shoulderL, B.elbowL, B.handL, 1, CH.armLSwing, CH.armLIn);
    arm(B.shoulderR, B.elbowR, B.handR, -1, CH.armRSwing, CH.armRIn);
    const leg = (hip: number, knee: number, foot: number, side: 1 | -1, o: number) => {
      b[hip].rotation.set(-p[o], 0, side * p[o + 1], 'XYZ');
      b[knee].rotation.set(p[o + 2], 0, 0);
      b[foot].rotation.set(p[o + 3], 0, 0);
    };
    leg(B.hipL, B.kneeL, B.footL, 1, CH.legLSwing);
    leg(B.hipR, B.kneeR, B.footR, -1, CH.legRSwing);

    // hat: squash under carried things, hide under the crown
    const hide = this.hatHide.x;
    const hs = p[CH.hatScale];
    const hatS = Math.max(0.001, hide);
    const fit = this.hatFit;
    b[B.hat].scale.set(fit * hatS * (1 + (1 - hs) * 0.35), fit * hatS * hs, fit * hatS * (1 + (1 - hs) * 0.35));
    b[B.hat].position.copy(this.rest[B.hat]).setY(this.rest[B.hat].y + this.headLift);
  }

  private secondary(dt: number, p: Float32Array, speed: number) {
    const b = this.bones;
    // acceleration in head-local frame
    this.bones[B.head].getWorldQuaternion(_q);
    const a = _v.copy(this.headAcc).applyQuaternion(_q.invert());
    const gEff = clamp((9.8 + a.y) / 9.8, 0, 2.2);

    // head lag (wobbly neck)
    this.headLagP.step(clamp(-a.z * 0.01, -0.35, 0.35), dt);
    this.headLagR.step(clamp(a.x * 0.01, -0.35, 0.35), dt);

    // hat chain
    const r = this.geo.hatRest;
    const k = r.spring;
    if (k > 0) {
      const ip = clamp(-a.z * 0.035 * k, -1.2, 1.2);
      const ir = clamp(a.x * 0.035 * k, -1.2, 1.2);
      const midP = this.hatMidP.step(r.mid.x * gEff + ip * 0.5, dt);
      const midR = this.hatMidR.step(r.mid.z * gEff + ir * 0.5, dt);
      const tipP = this.hatTipP.step(r.tip.x * gEff + ip, dt);
      const tipR = this.hatTipR.step(r.tip.z * gEff + ir, dt);
      b[B.hatMid].rotation.set(midP, 0, midR);
      b[B.hatTip].rotation.set(tipP, 0, tipR);
    }

    // scarf tails: wind drag when running + inertia + flutter
    const fl = Math.min(1, speed / 6);
    const t = this.time;
    const drag = Math.min(1.25, speed * 0.2);
    const sa = this.scarfA;
    const aP1 = sa[0].step(clamp(drag * 0.75 + a.z * 0.015 + Math.sin(t * 17) * 0.12 * fl, -0.6, 1.5), dt);
    const aR1 = sa[1].step(clamp(-a.x * 0.015 + Math.sin(t * 13 + 1) * 0.1 * fl, -0.8, 0.8), dt);
    const aP2 = sa[2].step(clamp(drag * 0.45 + Math.sin(t * 19 + 2) * 0.25 * fl, -0.6, 1.2), dt);
    const aR2 = sa[3].step(clamp(Math.sin(t * 15 + 3) * 0.2 * fl, -0.8, 0.8), dt);
    b[B.scarfA1].rotation.set(aP1, 0, aR1);
    b[B.scarfA2].rotation.set(aP2, 0, aR2);
    const sb = this.scarfB;
    const bP1 = sb[0].step(clamp(-drag * 0.25 + a.z * 0.012 + Math.sin(t * 16) * 0.08 * fl, -1.0, 0.12), dt);
    const bR1 = sb[1].step(clamp(-a.x * 0.012 + Math.sin(t * 12 + 2) * 0.15 * fl + 0.12 * fl, -0.8, 0.8), dt);
    const bP2 = sb[2].step(clamp(-drag * 0.2 + Math.sin(t * 18 + 1) * 0.2 * fl, -0.9, 0.3), dt);
    const bR2 = sb[3].step(clamp(Math.sin(t * 14) * 0.2 * fl, -0.8, 0.8), dt);
    b[B.scarfB1].rotation.set(bP1, 0, bR1);
    b[B.scarfB2].rotation.set(bP2, 0, bR2);

    // crown + hat hide
    const crownOn = this.crowned ? 1 : 0;
    this.hatHide.step(1 - crownOn, dt);
    if (this.crown) {
      const c = this.crownPop.step(crownOn, dt);
      this.crown.scale.setScalar(Math.max(0.001, c * 1.32));
      this.crown.visible = c > 0.01 || this.crowned;
    }
    void p;
  }

  private headWorldInRoot(out: THREE.Vector3) {
    // head centre in root-local coordinates
    this.head.getWorldPosition(out);
    return this.object.worldToLocal(out);
  }

  private dustPuff(amount: number) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.random() * 0.5;
      this.fx.emit('puff', {
        pos: _v.set(Math.cos(a) * 0.22, 0.06, Math.sin(a) * 0.22).clone(),
        vel: new THREE.Vector3(Math.cos(a) * 1.4, 0.4, Math.sin(a) * 1.4).multiplyScalar(0.6 + amount * 0.6),
        life: 0.5,
        size: 0.2 + amount * 0.1,
        grow: 1.4,
        drag: 4,
        color: '#e9f1ff',
        rot: Math.random() * 6,
      });
    }
  }

  private updateFx(dt: number, s: LocomotionSample) {
    const fx = this.fx;
    const ev = this.anim.events;
    const head = this.headWorldInRoot(new THREE.Vector3());
    this.fxClock += dt;
    if (ev.tumbleStart) {
      fx.emit('bang', { pos: head.clone().add(new THREE.Vector3(0.22, 0.48, 0)), vel: new THREE.Vector3(0, 0.6, 0), life: 0.7, size: 0.42, color: '#ffe14a', rot: 0.15 });
    }
    if (ev.hop && Math.random() < 0.6) fx.sparkleBurst(head.clone().add(new THREE.Vector3(0, 0.25, 0)), 3, 0.35);
    const em = ev.emoteFx;
    if (em) {
      const every = (period: number) => {
        if (this.fxClock >= period) {
          this.fxClock = 0;
          return true;
        }
        return false;
      };
      const rnd = () => Math.random() - 0.5;
      switch (em.kind) {
        case 'dance':
          if (every(0.42))
            fx.emit('note', {
              pos: head.clone().add(new THREE.Vector3(rnd() * 0.6, 0.35, rnd() * 0.3)),
              vel: new THREE.Vector3(rnd() * 0.4, 0.7, 0),
              life: 1.2,
              size: 0.2,
              color: ['#ff5d8f', '#ffd166', '#4cc9f0', '#80ed99'][Math.floor(Math.random() * 4)],
              spin: rnd() * 2,
            });
          break;
        case 'laugh':
          if (em.t < EMOTE_DURATION.laugh - 0.4 && every(0.38))
            fx.emit('ha', {
              pos: head.clone().add(new THREE.Vector3(rnd() * 0.7, 0.25 + Math.random() * 0.2, 0.15)),
              vel: new THREE.Vector3(rnd() * 0.3, 0.55, 0),
              life: 0.8,
              size: 0.46,
              color: '#fff3a0',
              rot: rnd() * 0.5,
            });
          break;
        case 'cry':
          if (em.t > 0.15 && em.t < EMOTE_DURATION.cry - 0.3 && every(0.06)) {
            this.head.getWorldQuaternion(_q);
            this.object.getWorldQuaternion(_qi);
            _q.premultiply(_qi.invert());
            for (const side of [1, -1]) {
              const eye = new THREE.Vector3(side * 0.11, 0.02, 0.27).applyQuaternion(_q).add(head);
              const vel = new THREE.Vector3(side * (0.75 + Math.random() * 0.35), 1.5 + Math.random() * 0.5, 0.45).applyQuaternion(_q);
              fx.emit('drop', { pos: eye, vel, life: 0.5, size: 0.085, gravity: 9, color: '#7cc4ff', pop: false, rot: -side * 0.6 });
            }
          }
          break;
        case 'celebrate':
          if (em.t > 0.85 && em.t < 0.9 + dt) {
            fx.sparkleBurst(head.clone().add(new THREE.Vector3(0, 0.1, 0)), 8, 0.4);
            fx.sparkleBurst(head.clone().add(new THREE.Vector3(0, 0.2, 0)), 14, 0.5, ['#ff5d8f', '#ffd166', '#4cc9f0', '#80ed99', '#b388ff'], 'confetti');
          }
          break;
        case 'wave':
          if (em.t > 0.4 && em.t < 0.4 + dt)
            fx.emit('heart', { pos: head.clone().add(new THREE.Vector3(-0.45, 0.35, 0.1)), vel: new THREE.Vector3(0, 0.5, 0), life: 1.1, size: 0.2, color: '#ff5d8f', rot: -0.2 });
          break;
        case 'taunt':
          if (em.t > 0.5 && em.t < 2.3 && every(0.5))
            fx.emit('bang', { pos: head.clone().add(new THREE.Vector3(rnd() * 0.4, 0.45, 0)), vel: new THREE.Vector3(0, 0.4, 0), life: 0.5, size: 0.34, color: '#ff8a5b', rot: rnd() });
          break;
      }
    }
    const sadOn = em?.kind === 'sad' && em.t > 0.3 && em.t < EMOTE_DURATION.sad - 0.3 ? 1 : 0;
    fx.cloud += (sadOn - fx.cloud) * (1 - Math.exp(-6 * dt));
    fx.dizzy = this.anim.dizzy;
    if (s.carrying && s.state !== 'tumbling' && Math.random() < dt * 0.8) {
      fx.emit('drop', { pos: head.clone().add(new THREE.Vector3(0.3, 0.12, 0.1)), vel: new THREE.Vector3(0.4, 0.3, 0), life: 0.6, size: 0.08, gravity: 3, color: '#a8dcff', rot: -0.4 });
    }
    fx.update(dt, head, this.time);
  }

  private applyGhost(g: number) {
    this.body.uniforms.uGhost.value = g;
    this.headMat.uniforms.uGhost.value = g;
    const on = g > 0.01;
    const mats = [this.body.material, this.headMat.material];
    if (on !== this.ghostApplied) {
      this.ghostApplied = on;
      for (const m of mats) {
        m.transparent = on;
        m.needsUpdate = true;
      }
    }
    const op = 1 - 0.42 * g;
    for (const m of mats) m.opacity = op;
    const cast = g < 0.5;
    this.skinned.castShadow = cast;
    this.head.castShadow = cast;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.object.removeFromParent();
    releaseCharacterGeometry(this.geo, this.quality);
    releaseBodyMaterial(this.body.material);
    this.headMat.material.dispose();
    headGeo[this.quality].release();
    this.skeleton.dispose();
    this.fx.dispose();
    if (this.crown) {
      crownGeo.release();
      crownMaterial.release();
    }
    if (this.faceUrl) releaseFace(this.faceUrl);
    this.fallback?.dispose();
    if (this.glbHead) disposeObject(this.glbHead);
  }
}

function disposeObject(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.isMesh) {
      m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
        mat.dispose();
      }
    }
  });
}

/** Create a character with dev overrides (hat / sweater design). Showcase + tests only. */
export async function createCharacterVisualDev(opts: CharacterVisualOptions, dev: CharacterDevOptions): Promise<CharacterVisual> {
  const c = new ChibiCharacter(opts, dev);
  await withTimeout(c.setAvatar(opts.profile.avatar), 4000);
  c.revealed = true;
  return c;
}

export const createCharacterVisual: CreateCharacterVisual = async (opts: CharacterVisualOptions) => {
  const c = new ChibiCharacter(opts);
  // Wait (briefly) for the face so the character usually appears complete; if the image is
  // slow the fallback face shows and the real face pops in when ready.
  await withTimeout(c.setAvatar(opts.profile.avatar), 4000);
  c.revealed = true;
  return c;
};

function withTimeout(p: Promise<void>, ms: number) {
  return Promise.race([p.catch(() => {}), new Promise<void>((r) => setTimeout(r, ms))]);
}
