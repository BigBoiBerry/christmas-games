// STUB — to be replaced by the audio agent. Silent implementation of AudioKit.
import type { AudioKit } from './types';

export function createAudioKit(): AudioKit {
  return {
    async unlock() {},
    play() {},
    music() {},
    setMasterVolume() {},
  };
}
