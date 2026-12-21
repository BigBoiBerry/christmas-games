import { GoogleGenAI } from '@google/genai';
import { setTimeout as delay } from 'node:timers/promises';
import { AVATAR_STYLE_PROMPT, DEFAULT_GEMINI_IMAGE_MODEL } from './prompts';

export class WorkshopError extends Error {}

// Start the clock at upload, including queue time. Reserve time for one transient
// retry. A blocked photo, bad configuration or zero quota won't benefit from retry.
export async function cartoonize(photo: Buffer, env: NodeJS.ProcessEnv, deadline: number,
  progress: (message: string) => void, prompt = AVATAR_STYLE_PROMPT): Promise<Buffer> {
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new WorkshopError('The cartoon workshop is offline.');
  const ai = new GoogleGenAI({ apiKey, httpOptions: { retryOptions: { attempts: 1 } } });
  const model = env.GEMINI_IMAGE_MODEL?.trim() || DEFAULT_GEMINI_IMAGE_MODEL;
  const contents = [
    { inlineData: { mimeType: 'image/jpeg', data: photo.toString('base64') } },
    { text: prompt },
  ];
  for (let attempt = 0; attempt < 2; attempt++) {
    const timeout = Math.min(attempt ? 40_000 : 25_000, deadline - Date.now());
    if (timeout < 1_000) break;
    const signal = AbortSignal.timeout(timeout);
    try {
      const response = await ai.models.generateContent({
        model, contents,
        config: {
          abortSignal: signal, httpOptions: { timeout },
          responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '1:1' },
        },
      });
      const image = response.candidates?.[0]?.content?.parts?.find(p =>
        !p.thought && p.inlineData?.mimeType?.startsWith('image/') && p.inlineData.data);
      if (!image?.inlineData?.data) throw new WorkshopError('We couldn’t draw this photo.');
      return Buffer.from(image.inlineData.data, 'base64');
    } catch (error) {
      if (error instanceof WorkshopError) throw error;
      const status = (error as { status?: number })?.status;
      if (status === 429 && error instanceof Error && /limit: 0\b/.test(error.message)) {
        throw new WorkshopError('Cartoon quota unavailable.');
      }
      if (status && status < 500 && status !== 408 && status !== 429) {
        throw new WorkshopError('The cartoon workshop is unavailable.');
      }
      if (attempt || Date.now() + 2000 >= deadline) break;
      progress('Giving the sleigh another push…');
      await delay(750);
    }
  }
  throw new WorkshopError('The cartoon workshop is busy.');
}
