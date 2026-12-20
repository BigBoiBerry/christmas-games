// Movement tuning. Round authors: design gaps/obstacles around these numbers (see host/src/README.md).
// Derived values (flat ground, full jump hold):
//   jump apex  = JUMP_VEL² / (2·|GRAVITY|)            ≈ 1.6 m
//   jump time  ≈ 0.38 s up + 0.33 s down              ≈ 0.71 s
//   jump reach ≈ RUN_SPEED · 0.71                     ≈ 5 m  (comfortable gap: ≤ 3.5 m)
//   dive       ≈ 3.5 m airborne + ~1 m slide           ≈ 4.5 m, body height 0.7 m while diving
export const GRAVITY = -22;
export const FIXED_DT = 1 / 60;

export const CAPSULE_RADIUS = 0.35;
export const CAPSULE_HALF = 0.35; // half of the cylinder part → total height 1.4
export const CENTER_HEIGHT = CAPSULE_HALF + CAPSULE_RADIUS; // feet → body centre (0.7)
export const PLAYER_MASS = 60;

export const RUN_SPEED = 7.0;
export const GROUND_ACCEL = 60; // m/s² toward target velocity
export const GROUND_DECEL = 70; // m/s² when stick released
export const TURN_BOOST = 1.6; // accel multiplier when reversing direction
export const AIR_ACCEL = 26;
export const AIR_DECEL = 5;
export const TURN_RATE = 16; // rad/s visual facing

export const JUMP_VEL = 8.4; // apex ≈ 1.6 m
export const JUMP_CUT_GRAVITY = 2.4; // gravity multiplier while rising with jump released (short hop)
export const FALL_GRAVITY = 1.35; // gravity multiplier while falling (snappy landings)
export const MAX_FALL = 26;
export const COYOTE_TIME = 0.1;
export const JUMP_BUFFER = 0.13;

export const DIVE_SPEED = 8.8;
export const DIVE_HOP = 4.2; // vertical kick when diving from the ground
export const DIVE_AIR_HOP = 2.6; // min vertical speed when diving mid-air
export const DIVE_SLIDE_DECEL = 13;
export const DIVE_SLIDE_TIME = 0.28; // min slide time on the belly before recovering
export const DIVE_RECOVER = 0.2; // getting-up time after a dive
export const DIVE_COOLDOWN = 0.35;
export const DIVE_HEIGHT = 0.7; // collider height while diving

export const TUMBLE_DEFAULT = 1.0;
export const TUMBLE_IMPACT_DV = 10.5; // unexpected horizontal Δv (m/s) in one step that knocks you over
export const GETUP_TIME = 0.4;

export const GRAB_RANGE = 1.2;
export const GRAB_HOLD_MAX = 2.2; // s a player can hold another player
export const GRAB_HOLDER_SPEED = 0.75;
export const GRAB_VICTIM_SPEED = 0.35;

export const SURFACE = {
  normal: { accel: 1, decel: 1, speed: 1, jump: 1 },
  ice: { accel: 0.12, decel: 0.04, speed: 1.15, jump: 1 },
  sticky: { accel: 0.6, decel: 1.3, speed: 0.45, jump: 0.65 },
} as const;
