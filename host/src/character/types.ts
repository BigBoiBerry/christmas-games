// Contract between the physics player controller (core) and the character visuals.
// OWNER: architect. Add-only changes allowed; note them in your commit message.
import type * as THREE from 'three';
import type { AvatarRef, PlayerProfile } from '../../../shared/protocol';

/** Physics/motor state, decided by the core player controller. Visuals map it to animation. */
export type MotorState =
  | 'ground' // standing / running, see velocity
  | 'air' // jumping or falling
  | 'diving' // belly-flop dive (forward lunge)
  | 'tumbling' // knocked over, ragdoll-ish spin, no control
  | 'getting-up'
  | 'grabbing' // arms out, holding/trying to hold something
  | 'finished' // crossed finish line / safe
  | 'eliminated';

export interface LocomotionSample {
  /** World-space velocity of the physics body, m/s. */
  velocity: THREE.Vector3;
  grounded: boolean;
  state: MotorState;
  /** True for the single frame a jump started / a landing happened (for squash & stretch, dust). */
  jumped: boolean;
  landed: boolean;
  /** Is the player carrying an object (Present Panic)? Arms up pose. */
  carrying: boolean;
}

/** One-shot or looping expressive animations triggered by the show (not by physics). */
export type CharacterEmote = 'wave' | 'dance' | 'laugh' | 'cry' | 'celebrate' | 'sad' | 'taunt';

/**
 * The visible character. Root origin is at the FEET, character faces +Z in local space.
 * The core controller sets object.position / object.quaternion every frame (interpolated);
 * the visual must animate only its children.
 *
 * Proportions (chibi, must match physics capsule): total height ~1.4 m, head ~0.6 m diameter,
 * body/legs ~0.8 m. Physics capsule: radius 0.35, total height 1.4 m.
 */
export interface CharacterVisual {
  readonly object: THREE.Object3D;
  /** Every render frame. dt in seconds. */
  update(dt: number, s: LocomotionSample): void;
  /** Expressive emote; overrides locomotion anim until done (or until stopEmote). */
  emote(e: CharacterEmote): void;
  stopEmote(): void;
  /** Swap face texture / 3D head when the avatar becomes ready (or changes). */
  setAvatar(avatar: AvatarRef): Promise<void>;
  /** Visual highlight: e.g. crown for the leader, glow ring, team colour band. */
  setDecoration(d: { crown?: boolean; teamColor?: string | null; ghost?: boolean }): void;
  /** Socket where carried objects should be parented (above head / in hands). */
  readonly carrySocket: THREE.Object3D;
  dispose(): void;
}

export interface CharacterVisualOptions {
  profile: PlayerProfile;
  quality: 'low' | 'high';
}

export type CreateCharacterVisual = (opts: CharacterVisualOptions) => Promise<CharacterVisual>;
