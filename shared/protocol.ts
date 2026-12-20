// Wire protocol between phone controllers, the Node server and the TV host.
// OWNER: architect. Add-only changes are allowed if you need them; mention them in your
// commit message ("protocol: added X"). Never rename/remove fields without coordination.

export const PROTOCOL_VERSION = 1;
export const MAX_PLAYERS = 12;
/** Phones send input at most this often (and immediately on button changes). */
export const INPUT_SEND_HZ = 30;
/** WebSocket path (same origin as the page). Connect with a role query param:
 *  new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${WS_PATH}?role=host`)
 *  (or `?role=player`). JSON text frames, one message per frame. */
export const WS_PATH = '/ws';

/** 12 distinct, saturated colors that read well on snow. Assigned by the server in order. */
export const PLAYER_COLORS = [
  '#e63946', // red
  '#2a9d8f', // teal
  '#f4a261', // orange
  '#457b9d', // blue
  '#9b5de5', // purple
  '#06d6a0', // mint
  '#ff70a6', // pink
  '#ffd166', // gold
  '#3a86ff', // bright blue
  '#8ac926', // lime
  '#ff595e', // coral
  '#6d597a', // plum
] as const;

export type PlayerId = string;

export type AvatarStatus = 'none' | 'pending' | 'ready' | 'failed';

/** Everything the TV needs to dress a player's character. URLs are same-origin paths. */
export interface AvatarRef {
  status: AvatarStatus;
  /** Cartoon face texture: square PNG with transparent background, face centred and filling
   *  ~80% of the frame, front-facing, ~512px. Used by the face-mapped head (baseline). */
  faceUrl?: string;
  /** Cartoon portrait (head + shoulders), square PNG. For UI cards, podium, phone. */
  portraitUrl?: string;
  /** Optional upgrade: generated 3D head as .glb. Origin at neck base, facing +Z, ~1 unit tall. */
  headModelUrl?: string;
  /** Original upload. Only used as last-resort fallback. */
  photoUrl?: string;
  /** Colours sampled from the photo, for tinting hair/skin on fallback heads. CSS hex. */
  palette?: { skin?: string; hair?: string };
  /** Human-readable progress or error text for the phone UI. */
  message?: string;
}

export interface PlayerProfile {
  id: PlayerId;
  name: string;
  /** CSS hex from PLAYER_COLORS. */
  color: string;
  colorIndex: number;
  avatar: AvatarRef;
  connected: boolean;
}

/** A pre-generated character (from photos supplied before the party) a player can claim. */
export interface AvatarPreset {
  id: string;
  name: string;
  avatar: AvatarRef;
  claimedBy?: PlayerId;
}

export type RoundKind = 'race' | 'survival' | 'team' | 'final';
export type PlayerRoundStatus = 'waiting' | 'playing' | 'finished' | 'eliminated' | 'spectating';
export type ShowPhase =
  | 'lobby'
  | 'round-intro'
  | 'countdown'
  | 'playing'
  | 'round-results'
  | 'standings'
  | 'final-podium';

export interface RoundInfo {
  id: string;
  title: string;
  kind: RoundKind;
  tagline: string;
  howTo: string;
  /** 1-based index in the show, and total rounds. */
  index: number;
  total: number;
}

export interface TeamInfo {
  id: number;
  name: string;
  color: string;
}

export interface InputState {
  /** Analog stick in -1..1; x = right, y = up on the stick (= away from camera). |v| <= 1. */
  moveX: number;
  moveY: number;
  jump: boolean;
  dive: boolean;
  grab: boolean;
}

export const NEUTRAL_INPUT: InputState = { moveX: 0, moveY: 0, jump: false, dive: false, grab: false };

export type EmoteId = 'wave' | 'dance' | 'laugh' | 'cry';

// ---------------------------------------------------------------------------
// Phone -> Server
// Selfie upload is HTTP, not WS:  POST /api/avatar  (see server/avatar/types.ts)
export type PhoneToServer =
  | { t: 'join'; room: string; name: string; resumeToken?: string }
  | { t: 'claim-preset'; presetId: string }
  | { t: 'input'; seq: number; input: InputState }
  | { t: 'emote'; emote: EmoteId }
  | { t: 'ready'; ready: boolean }
  /** Lobby only: the first player to join is the "VIP" and may start the show from the phone. */
  | { t: 'start-show' }
  | { t: 'ping'; at: number };

// Server -> Phone
export type ServerToPhone =
  | { t: 'welcome'; you: PlayerProfile; resumeToken: string; isVip: boolean; presets: AvatarPreset[] }
  | { t: 'error'; code: 'room-not-found' | 'room-full' | 'name-taken' | 'bad-request'; message: string }
  | { t: 'profile'; you: PlayerProfile }
  | { t: 'presets'; presets: AvatarPreset[] }
  | { t: 'show'; phase: ShowPhase; round?: RoundInfo; endsAt?: number }
  | { t: 'status'; status: PlayerRoundStatus; place?: number; score?: number; team?: TeamInfo }
  | { t: 'haptic'; pattern: number[] }
  | { t: 'toast'; text: string }
  | { t: 'pong'; at: number }
  | { t: 'host-gone' };

// Host (TV) -> Server
export type HostToServer =
  | { t: 'host-hello'; room?: string }
  | { t: 'to-player'; playerId: PlayerId; msg: ServerToPhone }
  | { t: 'broadcast'; msg: ServerToPhone }
  | { t: 'kick'; playerId: PlayerId };

// Server -> Host
export type ServerToHost =
  | { t: 'room'; room: string; joinUrl: string; players: PlayerProfile[]; presets: AvatarPreset[] }
  | { t: 'player-joined'; player: PlayerProfile }
  /** Name, avatar or connection state changed. */
  | { t: 'player-updated'; player: PlayerProfile }
  /** Permanently removed (kicked or timed out). */
  | { t: 'player-left'; playerId: PlayerId }
  | { t: 'input'; playerId: PlayerId; seq: number; input: InputState }
  | { t: 'emote'; playerId: PlayerId; emote: EmoteId }
  | { t: 'ready'; playerId: PlayerId; ready: boolean }
  | { t: 'start-show'; playerId: PlayerId };
