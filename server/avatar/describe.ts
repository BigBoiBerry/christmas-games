// Likeness step 1: a fast text call that finds the head in the photo and writes down what makes
// this person recognisable. The image model then gets a tight head crop (more face pixels) and
// these notes, so it keeps the real face instead of drifting to a generic cute cartoon.
// Optional: any failure or timeout returns undefined and the pipeline uses the plain photo.
import { GoogleGenAI, Type } from '@google/genai';
import sharp from 'sharp';
import { DEFAULT_GEMINI_TEXT_MODEL, DESCRIBE_PROMPT } from './prompts';

export interface HairNotes {
  /** none = bald/shaved. */
  length: 'none' | 'buzz' | 'short' | 'medium' | 'long';
  volume: 'flat' | 'normal' | 'big';
  style: string;
  colour: string;
  /** Hat, hood or scarf hides most of the hair: the model has to infer it. */
  covered: boolean;
}

export interface PersonNotes {
  /** Head incl. hair, image pixels of the normalised photo. */
  box?: { left: number; top: number; width: number; height: number };
  age: number;
  presentation: string;
  face: string;
  skin: string;
  hair: HairNotes;
  brows: string;
  eyes: string;
  nose: string;
  mouth: string;
  facialHair: string;
  glasses: string;
  marks: string;
  distinctive: string;
}

const SCHEMA = {
  type: Type.OBJECT,
  properties: {
    headBox: { type: Type.ARRAY, items: { type: Type.INTEGER }, description: '[ymin, xmin, ymax, xmax] 0-1000 of the main person\'s head including all hair, forehead to chin' },
    age: { type: Type.INTEGER },
    presentation: { type: Type.STRING, description: 'man, woman, boy, girl, or person' },
    face: { type: Type.STRING },
    skin: { type: Type.STRING },
    hairLength: { type: Type.STRING, enum: ['none', 'buzz', 'short', 'medium', 'long'] },
    hairVolume: { type: Type.STRING, enum: ['flat', 'normal', 'big'] },
    hairStyle: { type: Type.STRING },
    hairColour: { type: Type.STRING },
    hairCovered: { type: Type.BOOLEAN },
    brows: { type: Type.STRING },
    eyes: { type: Type.STRING },
    nose: { type: Type.STRING },
    mouth: { type: Type.STRING },
    facialHair: { type: Type.STRING },
    glasses: { type: Type.STRING },
    marks: { type: Type.STRING },
    distinctive: { type: Type.STRING },
  },
  required: ['headBox', 'age', 'presentation', 'face', 'skin', 'hairLength', 'hairVolume', 'hairStyle',
    'hairColour', 'hairCovered', 'brows', 'eyes', 'nose', 'mouth', 'facialHair', 'glasses', 'marks', 'distinctive'],
};

const clip = (s: unknown, n = 160) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T) =>
  options.includes(v as T) ? v as T : fallback;

export function parseNotes(json: string, width: number, height: number): PersonNotes {
  const r = JSON.parse(json);
  let box: PersonNotes['box'];
  const b = r.headBox;
  if (Array.isArray(b) && b.length === 4 && b.every((v: unknown) => Number.isFinite(v))) {
    const [y0, x0, y1, x1] = b.map((v: number) => Math.min(1000, Math.max(0, v)) / 1000);
    if (x1 - x0 > 0.03 && y1 - y0 > 0.03) {
      box = { left: x0 * width, top: y0 * height, width: (x1 - x0) * width, height: (y1 - y0) * height };
    }
  }
  return {
    box,
    age: Math.min(100, Math.max(3, Math.round(Number(r.age) || 30))),
    presentation: clip(r.presentation, 20) || 'person',
    face: clip(r.face), skin: clip(r.skin), brows: clip(r.brows), eyes: clip(r.eyes),
    nose: clip(r.nose), mouth: clip(r.mouth), facialHair: clip(r.facialHair), glasses: clip(r.glasses),
    marks: clip(r.marks), distinctive: clip(r.distinctive, 240),
    hair: {
      length: oneOf(r.hairLength, ['none', 'buzz', 'short', 'medium', 'long'] as const, 'short'),
      volume: oneOf(r.hairVolume, ['flat', 'normal', 'big'] as const, 'normal'),
      style: clip(r.hairStyle, 200), colour: clip(r.hairColour, 80), covered: r.hairCovered === true,
    },
  };
}

export async function describePerson(photo: Buffer, env: NodeJS.ProcessEnv, timeout: number): Promise<PersonNotes | undefined> {
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey || timeout < 1500) return;
  try {
    const { width = 1024, height = 1024 } = await sharp(photo).metadata();
    const ai = new GoogleGenAI({ apiKey, httpOptions: { retryOptions: { attempts: 1 } } });
    const response = await ai.models.generateContent({
      model: env.GEMINI_TEXT_MODEL?.trim() || DEFAULT_GEMINI_TEXT_MODEL,
      contents: [{ inlineData: { mimeType: 'image/jpeg', data: photo.toString('base64') } }, { text: DESCRIBE_PROMPT }],
      config: {
        // Abort locally: the API rejects server deadlines under 10 s.
        abortSignal: AbortSignal.timeout(timeout),
        responseMimeType: 'application/json', responseSchema: SCHEMA,
        thinkingConfig: { thinkingBudget: 0 }, temperature: 0.2,
      },
    });
    return response.text ? parseNotes(response.text, width, height) : undefined;
  } catch (error) {
    if (env.AVATAR_DEBUG) console.warn('describe failed', error instanceof Error ? error.message : error);
    return;
  }
}

/** Crop around the head with room for hair volume, neck and shoulders (square unless the photo is too narrow). */
export async function cropToHead(photo: Buffer, box: PersonNotes['box']): Promise<Buffer> {
  if (!box) return photo;
  const { width = 0, height = 0 } = await sharp(photo).metadata();
  const want = Math.max(box.width, box.height) * 2.1;
  const w = Math.round(Math.min(want, width));
  const h = Math.round(Math.min(want, height));
  if (Math.min(w, h) < 64 || w * h > width * height * 0.85) return photo;
  // A third of the spare height above the hair, the rest for neck and shoulders.
  const left = Math.round(Math.min(Math.max(0, box.left + box.width / 2 - w / 2), width - w));
  const top = Math.round(Math.min(Math.max(0, box.top - (h - box.height) * 0.3), height - h));
  return sharp(photo).extract({ left, top, width: w, height: h })
    .resize(1024, 1024, { fit: 'inside' }).jpeg({ quality: 92 }).toBuffer();
}

/** Notes → sentences for the image prompt. */
export function notesPrompt(n: PersonNotes): string {
  const hair = n.hair.length === 'none' ? 'bald or shaved head'
    : `${n.hair.length} ${n.hair.volume === 'normal' ? '' : n.hair.volume + ' '}${n.hair.colour} hair, ${n.hair.style}`;
  const lines = [
    `This is a ${n.age}-year-old ${n.presentation}. Draw them at that age with ${n.age >= 16 ? 'adult' : 'their real'} facial proportions.`,
    `Face shape: ${n.face}. Skin: ${n.skin}.`,
    `Hair: ${hair}.${n.hair.covered ? ' The photo hides part of the hair under headwear; show this natural hairstyle with no headwear.' : ''}`,
    `Eyebrows: ${n.brows}. Eyes: ${n.eyes}. Nose: ${n.nose}. Mouth and smile: ${n.mouth}.`,
    /^(none|no)\b/i.test(n.facialHair) ? 'Clean-shaven.' : `Facial hair: ${n.facialHair}.`,
    /^(none|no)\b/i.test(n.glasses) ? 'No glasses.' : `Glasses, clearly visible: ${n.glasses}.`,
    /^(none|no)\b/i.test(n.marks) ? '' : `Marks: ${n.marks}.`,
    `Most recognisable traits, push these slightly like a friendly caricature: ${n.distinctive}.`,
  ];
  return lines.filter(Boolean).join('\n');
}
