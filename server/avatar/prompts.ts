// Stable reference editing model. Other image-capable IDs can be set with GEMINI_IMAGE_MODEL.
export const DEFAULT_GEMINI_IMAGE_MODEL = 'gemini-nano-banana-3';

// Keep proportions and sweater colour consistent across players. A visible neck gives the
// silhouette cutter a landmark. The single green screen also keys gaps between curls.
export const AVATAR_STYLE_PROMPT = `Create one playful chibi bust of the reference person as an original soft 3D animated movie character. Sculpt broad rounded shapes, chunky grouped locks, big expressive eyes with bright catchlights, a simplified nose and smooth satin cheeks. Warm softbox, neutral fill, gentle rim, no outlines or realistic pores.
Preserve recognisable age, skin tone, face shape, distinctive nose, brows, freckles, hairline, hair length, part, texture and colour. Match any glasses, facial hair and earrings exactly. Keep their individuality at thumbnail size.
Square, straight on, level gaze, eyes open at camera, friendly smile. Centre the entire oversized head with 7% clear space above hair and on both sides. Chin at 78% height with a distinct shadow underneath. Show a short narrow neck and only the tops of shoulders in a cranberry knitted crewneck. Sweep long hair behind shoulders.
Flat solid chroma green #00FF00 behind the subject, edge to edge. No coloured spill or glow around hair, no backdrop shadows, props, hats, text, borders or logos.`;
