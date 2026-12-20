// STUB — to be replaced by the character agent. A plain capsule + sphere head with face texture.
import * as THREE from 'three';
import type { AvatarRef } from '../../../shared/protocol';
import type { CharacterVisual, CharacterVisualOptions, CreateCharacterVisual, LocomotionSample } from './types';

export const createCharacterVisual: CreateCharacterVisual = async (opts: CharacterVisualOptions) => {
  const root = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: opts.profile.color, roughness: 0.6 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.3, 4, 12), bodyMat);
  body.position.y = 0.5;
  body.castShadow = true;
  const headMat = new THREE.MeshStandardMaterial({ color: '#f1d1b5', roughness: 0.7 });
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 24, 16), headMat);
  head.position.y = 1.1;
  head.castShadow = true;
  const carrySocket = new THREE.Object3D();
  carrySocket.position.y = 1.6;
  root.add(body, head, carrySocket);

  const visual: CharacterVisual = {
    object: root,
    carrySocket,
    update(_dt: number, _s: LocomotionSample) {},
    emote() {},
    stopEmote() {},
    async setAvatar(avatar: AvatarRef) {
      if (!avatar.faceUrl) return;
      const tex = await new THREE.TextureLoader().loadAsync(avatar.faceUrl);
      tex.colorSpace = THREE.SRGBColorSpace;
      headMat.map = tex;
      headMat.color.set('#ffffff');
      headMat.needsUpdate = true;
    },
    setDecoration() {},
    dispose() {
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
      bodyMat.dispose();
      headMat.dispose();
    },
  };
  await visual.setAvatar(opts.profile.avatar).catch(() => {});
  return visual;
};
