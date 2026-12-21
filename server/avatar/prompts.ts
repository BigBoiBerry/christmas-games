// Stable reference editing model. Other image-capable IDs can be set with GEMINI_IMAGE_MODEL.
export const DEFAULT_GEMINI_IMAGE_MODEL = 'gemini-nano-banana-3';
// Fast vision model for the likeness notes + head box. Override with GEMINI_TEXT_MODEL.
export const DEFAULT_GEMINI_TEXT_MODEL = 'gemini-3.1-flash-lite';

export const DESCRIBE_PROMPT = `You help a caricature artist draw a recognisable cartoon of the main person in this photo (the largest, most central face).
Return the bounding box of their whole head including all hair, then describe concretely and briefly what makes THIS face different from an average face. Be specific about shapes and proportions (e.g. "long narrow face, strong square jaw, pointed chin", "wide round face, full cheeks"), not compliments.
- skin: tone and undertone.
- hairStyle: cut, parting side, direction it is combed, fringe/bangs, hairline, texture (straight, wavy, curly), whether it looks wet or slicked back, and how far it falls (ears, chin, shoulders, chest).
- hairColour: precise colour incl. highlights or roots. hairCovered: true if a hat, hood or scarf hides most of the hair.
- brows: thickness, shape, colour. eyes: shape, size relative to face, lids, spacing, colour.
- nose: size, length, bridge, tip. mouth: width, lips, teeth and smile shape.
- facialHair: exact type and colour, or "none". glasses: frame shape, thickness, colour, or "none".
- marks: freckles, moles, dimples, scars, or "none".
- distinctive: the three facial or hair features a family member would recognise first (not clothing, headwear or lighting).
Describe the person, not the lighting or colour cast of the photo.`;

// Keep proportions and sweater colour consistent across players. A visible neck gives the
// silhouette cutter a landmark. The single green screen also keys gaps between curls.
// Likeness rules come first: the old prompt's "big expressive eyes" turned adults into
// generic big-eyed kids.
const STYLE = `Create a portrait of the reference person as a soft 3D animated film character, like a high-end stylised caricature. The family must recognise exactly who it is at a glance.
Likeness first: keep their real face shape and proportions (face length and width, jaw, chin, cheekbones, eye spacing, nose length and width, mouth width, ear size) and their apparent age. Exaggerate their most distinctive traits a little instead of making them generically cute. Eyes keep their true shape, lids and colour and are only slightly enlarged, never round doll or anime eyes. Adults and teens must look their age, not like children.
Hair exactly like the photo: same cut, length, parting, direction, volume, hairline, texture and colour. Wet or slicked-back hair stays slicked back. Match any glasses (frame shape, thickness, colour, clear lenses, fully visible), facial hair, freckles, moles and earrings exactly.
Style: clearly a stylised 3D animated character, not a photo: smooth simplified skin, softly rounded forms, clean sculpted hair locks with a soft sheen, eyes 10-15% larger than real but true to their shape, slightly bigger head, warm softbox key, gentle rim light, no outlines, no pores. Friendly expression with their own smile.
Framing: square, head straight on and level, eyes open at camera. Centre the head, slightly oversized, with 6% clear space above the hair and on both sides. Chin at 78% height with a soft shadow underneath. Show the neck and only the tops of the shoulders in a plain cranberry knitted crewneck. Long hair falls behind the shoulders.
Flat solid chroma green #00FF00 behind the subject, edge to edge. No coloured spill or glow around hair, no backdrop shadows, props, hats, hoods, text, borders or logos.`;

export const AVATAR_STYLE_PROMPT = STYLE;

export function avatarPrompt(notes?: string) {
  return notes ? `${STYLE}\n\nNotes about this person from the photo (follow them):\n${notes}` : STYLE;
}
