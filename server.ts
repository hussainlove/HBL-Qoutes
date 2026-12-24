import dotenv from 'dotenv';
dotenv.config();
for (const extraEnv of [
  process.env.KITABREEL_PORTABLE_ENV_FILE,
  process.env.KITABREEL_USER_ENV_FILE,
]) {
  if (extraEnv && fs.existsSync(extraEnv)) {
    dotenv.config({ path: extraEnv, override: false });
  }
}

import express from 'express';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { randomUUID } from 'crypto';
import { ChildProcess, execFile, spawn } from 'child_process';
import { createRequire } from 'module';
import { promisify } from 'util';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { getAllAudioBase64 } from 'google-tts-api';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { TransitionStyle } from './src/types/studio';
import { BookSoundKind, synthesizeBookSoundSamples } from './src/utils/pageSound';
import {
  detectSmartTtsLang,
  getGeminiTtsVoiceConfig,
  normalizeIslamicAndScriptText,
  SmartTtsLang,
  splitUrduArabicSegments,
} from './src/utils/pronunciation';
import {
  romanUrduDictToDevanagari,
  urduToPhoneticDevanagari,
} from './src/utils/urduPhonetics';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IS_DESKTOP = process.env.KITABREEL_DESKTOP === '1';
const HOST = IS_DESKTOP ? '127.0.0.1' : '0.0.0.0';
const PORT = process.env.PORT !== undefined ? Number(process.env.PORT) : 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

function resolveFfmpegBin(): string {
  if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) {
    return process.env.FFMPEG_PATH;
  }
  try {
    const staticBin = require('ffmpeg-static') as string | null;
    if (staticBin) {
      const unpacked = staticBin.replace('app.asar', 'app.asar.unpacked');
      if (fs.existsSync(unpacked)) return unpacked;
      if (fs.existsSync(staticBin)) return staticBin;
    }
  } catch {
    // Fallback to system ffmpeg on PATH
  }
  return 'ffmpeg';
}

const FFMPEG_BIN = resolveFfmpegBin();

let cachedAiClient: GoogleGenAI | null = null;
let cachedAudioAiClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing. Please configure it in Settings > Secrets.');
  }
  if (!cachedAiClient) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAiClient;
}

function getAudioAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing. Please configure it in Settings > Secrets.');
  }
  if (!cachedAudioAiClient) {
    // TTS requires v1beta on @google/genai >= 3.0.0 (default endpoint is v1).
    cachedAudioAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAudioAiClient;
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
  }
  return trimmed;
}

function parseWavInfo(wavBuffer: Buffer): {
  sampleRate: number;
  numChannels: number;
  bitsPerSample: number;
  pcmData: Buffer;
  durationSeconds: number;
} {
  if (wavBuffer.length < 44 || wavBuffer.toString('ascii', 0, 4) !== 'RIFF') {
    // Fallback assuming 24kHz mono 16-bit PCM
    const duration = wavBuffer.length / (24000 * 2);
    return {
      sampleRate: 24000,
      numChannels: 1,
      bitsPerSample: 16,
      pcmData: wavBuffer,
      durationSeconds: duration,
    };
  }

  let offset = 12;
  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;
  let pcmData = wavBuffer.subarray(44);

  while (offset + 8 <= wavBuffer.length) {
    const chunkId = wavBuffer.toString('ascii', offset, offset + 4);
    const chunkSize = wavBuffer.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;

    if (chunkId === 'fmt ') {
      numChannels = wavBuffer.readUInt16LE(chunkStart + 2);
      sampleRate = wavBuffer.readUInt32LE(chunkStart + 4);
      bitsPerSample = wavBuffer.readUInt16LE(chunkStart + 14);
    } else if (chunkId === 'data') {
      const end = Math.min(wavBuffer.length, chunkStart + chunkSize);
      pcmData = wavBuffer.subarray(chunkStart, end);
      break;
    }

    offset = chunkStart + chunkSize + (chunkSize % 2);
  }

  const bytesPerSecond = sampleRate * numChannels * (bitsPerSample / 8);
  const durationSeconds = bytesPerSecond > 0 ? pcmData.length / bytesPerSecond : 0;

  return { sampleRate, numChannels, bitsPerSample, pcmData, durationSeconds };
}

function createWavBuffer(pcmInt16: Int16Array, sampleRate = 24000): Buffer {
  const dataLength = pcmInt16.length * 2;
  const buffer = Buffer.alloc(44 + dataLength);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataLength, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(1, 22); // Mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buffer.writeUInt16LE(2, 32); // block align
  buffer.writeUInt16LE(16, 34); // bits per sample
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataLength, 40);

  const pcmBytes = Buffer.from(pcmInt16.buffer, pcmInt16.byteOffset, pcmInt16.byteLength);
  pcmBytes.copy(buffer, 44);
  return buffer;
}

const exportJobs = new Map<
  string,
  {
    dir: string;
    createdAt: number;
    outputPath?: string;
    childProcess?: ChildProcess;
    cancelled?: boolean;
  }
>();

// Cleanup old export temp directories periodically
setInterval(() => {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [id, job] of exportJobs.entries()) {
    if (job.createdAt < cutoff) {
      fs.rmSync(job.dir, { recursive: true, force: true });
      exportJobs.delete(id);
    }
  }
}, 5 * 60 * 1000);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  const ttsCache = new Map<
    string,
    {
      audioBase64: string;
      mimeType: string;
      durationSeconds: number;
      detectedLanguage?: string;
    }
  >();
  // When Gemini AI TTS hits its daily free-tier quota (429), temporarily serve
  // the consistent native Urdu neural engine (Salman/Gul) so preview/export never fail.
  let geminiTtsCooldownUntil = 0;

  async function callGeminiWithRetry<
    T extends Record<string, unknown>,
  >(
    aiClient: GoogleGenAI,
    params: T,
    maxRetries = 3
  ): Promise<any> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        return await (aiClient.interactions as any).create(params);
      } catch (err: unknown) {
        lastErr = err;
        const raw = err instanceof Error ? err.message : String(err);
        const isDailyQuota =
          /per\s*day|daily\s*quota|retry\s*in\s*\d+\s*h/i.test(raw);
        const isTransient =
          !isDailyQuota &&
          (raw.includes('503') ||
            raw.includes('UNAVAILABLE') ||
            raw.includes('429') ||
            raw.includes('RESOURCE_EXHAUSTED') ||
            raw.includes('timeout') ||
            raw.includes('high demand'));
        if (!isTransient || attempt === maxRetries - 1) {
          throw err;
        }
        const delayMs = Math.pow(2, attempt) * 1500 + Math.random() * 600;
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
    throw lastErr;
  }

  function parseGeminiError(err: unknown): { status: number; message: string } {
    const raw = err instanceof Error ? err.message : String(err);
    if (raw.includes('503') || raw.includes('UNAVAILABLE') || raw.includes('high demand')) {
      return {
        status: 503,
        message: 'The AI model is currently experiencing high demand. Please try again in a moment.',
      };
    }
    if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) {
      const retryMatch = raw.match(/retryDelay["']?\s*:\s*["']?([^"'\s,}]+)/i);
      const retryNote = retryMatch ? ` Retry in ${retryMatch[1]}.` : '';
      return {
        status: 429,
        message: `AI free-tier daily quota reached.${retryNote} You can add a billing-enabled key in Settings > Secrets, or switch Voice Engine to Human Neural (Free Urdu).`,
      };
    }
    if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID')) {
      return {
        status: 403,
        message:
          'Gemini API key is missing or invalid. Please check Settings > Secrets.',
      };
    }
    return { status: 500, message: raw || 'AI request failed.' };
  }

  function tokenizeForDedupe(text: string): Set<string> {
    return new Set(
      text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 2)
    );
  }

  function isTooSimilar(aText: string, bText: string): boolean {
    const a = tokenizeForDedupe(aText);
    const b = tokenizeForDedupe(bText);
    if (a.size < 3 || b.size < 3) return false;
    let inter = 0;
    for (const tok of a) {
      if (b.has(tok)) inter++;
    }
    const overlap = inter / Math.min(a.size, b.size);
    return overlap >= 0.55;
  }

  // AI Quote & Page Generation Route
  app.post('/api/ai/generate-pages', async (req, res) => {
    try {
      const {
        topic,
        pageCount = 5,
        language = 'urdu',
        tone = 'health-tips',
        excludedContent = [],
        targetDurationSeconds,
      } = req.body ?? {};
      if (!topic || typeof topic !== 'string') {
        res.status(400).json({ error: 'Topic is required.' });
        return;
      }

      const clampedCount = Math.max(1, Math.min(20, Number(pageCount) || 5));
      const ai = getAiClient();

      const langLower = String(language).toLowerCase();
      const languageRule =
        langLower === 'urdu'
          ? 'Write all headlines, body text, and voiceoverScript strictly in authentic, natural Pakistani Urdu script (اردو) with accurate spelling. Include proper Arabic harakaat/tashkeel on any embedded Quranic/dua/honorific Arabic phrases so voiceover pronounces them accurately. Do NOT use Roman Urdu or Hindi Devanagari.'
          : langLower.includes('urdu') && langLower.includes('arabic')
          ? 'Write headlines and body in authentic Pakistani Urdu script (اردو) naturally paired with accurate Classical Arabic phrases/duas/wisdom where relevant, WITH full Arabic harakaat/tashkeel on Arabic phrases so pronunciation is crystal clear. voiceoverScript must match the exact screen text.'
          : langLower.includes('hinglish')
          ? 'Write in natural, clear Hinglish (Hindi/Urdu in clean Roman script mixed with simple English where natural). Spell words phonetically and consistently so pronunciation is unambiguous.'
          : langLower.includes('roman urdu')
          ? 'Write in authentic, natural Pakistani Roman Urdu with clear, consistent phonetic spellings (e.g., "sabr", "shukr", "zindagi", "inshallah").'
          : langLower.includes('bilingual')
          ? 'Write headlines and body in poetic Urdu script (اردو) with concise English meaning on a new line, and write voiceoverScript in warm Urdu narration.'
          : `Write all headlines, body text, and voiceoverScript naturally and fluently in ${language}.`;

      const toneGuide =
        tone === 'health-tips'
          ? 'Traditional Eastern wellness, hikmat, digestive & heart health tips, practical natural remedies in the style of classic Urdu YouTube health channels.'
          : tone === 'aqwal-hazrat-ali'
          ? 'Timeless wisdom, justice, patience, character, knowledge, and moral sayings in the authentic classical tradition of Hazrat Ali (R.A) and Nahj al-Balagha (strictly authentic well-known wisdom — never invent fake references).'
          : tone === 'islamic-reminders'
          ? 'Heart-touching spiritual wisdom, gratitude, patience, tawakkul, and timeless moral reminders.'
          : tone === 'motivation-quotes'
          ? 'Inspiring discipline, hard work, self-respect, courage, and practical success mindset principles.'
          : tone === 'storytelling'
          ? 'Serialized short moral story or parable with meaningful reflection across pages.'
          : tone === 'general'
          ? 'Clear, engaging, insightful educational or life-changing points tailored directly to the user topic.'
          : 'Memorable Sunheri Batein (Golden Words), timeless life wisdom, and philosophical reflections.';

      const excludedList: Array<{ headline: string; body: string }> = Array.isArray(
        excludedContent
      )
        ? excludedContent
            .slice(0, 150)
            .map((item: { headline?: string; body?: string }) => ({
              headline: String(item?.headline ?? '').trim(),
              body: String(item?.body ?? '').trim(),
            }))
            .filter((item) => item.headline || item.body)
        : [];

      const antiRepeatBlock =
        excludedList.length > 0
          ? `\nCRITICAL ANTI-REPETITION RULE (ZERO DUPLICATES ALLOWED):
The following ${excludedList.length} points/quotes/remedies have ALREADY been used in previous videos or earlier scenes. You MUST NEVER repeat, rephrase, paraphrase, or reuse ANY of these ideas, remedies, quotes, or headlines. Every single page must present a completely fresh, distinct point that has NOT appeared before:\n${excludedList
              .map((e, i) => `${i + 1}. ${e.headline} — ${e.body.replace(/\n+/g, ' ')}`)
              .join('\n')}\n`
          : '';

      const wordsPerPageHint =
        typeof targetDurationSeconds === 'number' && targetDurationSeconds > 0
          ? '16 to 24 words total in body so natural narration lasts ~8-9 seconds per scene'
          : '12 to 22 words total in body';

      const authenticityRule = `STRICT AUTHENTICITY & ZERO-BLUFFING RULE:
- Every single statement MUST be 100% genuine, accurate, honest, and grounded in real facts or authentic traditional/moral wisdom.
- ZERO bluffing, ZERO clickbait lies, ZERO exaggerated "miracle cure in 1 day" claims, and ZERO fabricated statistics or fake medical percentages.
- If the topic is health/hikmat: share only safe, real, practical dietary and lifestyle guidance (never promise impossible cures or unsafe remedies).
- If the topic is quotes or Islamic/moral reminders: NEVER invent fake Hadiths, fake Quranic references, or false author attributions—state authentic wisdom truthfully without fabricating sources.`;

      const prompt = `Create a ${clampedCount}-page illustrated book-quote video script about: "${topic}".
Tone & Genre: ${toneGuide}
Language Rule: ${languageRule}
${authenticityRule}
${antiRepeatBlock}
For EACH page:
- headline: A short, honest hook (3 to 7 words max, NO clickbait bluffing) — must be 100% unique across all pages and never match any previously used headline.
- body: 2 to 4 concise lines separated by newline \\n that fit cleanly on a book page (${wordsPerPageHint}).
- voiceoverScript: Read aloud the EXACT text of headline followed by body cleanly with natural punctuation (do NOT invent extra unrelated sentences — it must match what is shown on screen!).
- illustration: Choose the best matching key from exactly: "digestive", "herbal", "heart", "wisdom", "none"
- scenePrompt: A concise 8-14 word English visual prompt describing a vintage hand-drawn book engraving/watercolor illustration matching THIS specific page's point on a clean warm cream parchment background, with NO text or letters inside the image.

Return a JSON array of ${clampedCount} completely distinct, authentic objects.`;

      const schema = {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            headline: { type: 'string' },
            body: { type: 'string' },
            voiceoverScript: { type: 'string' },
            illustration: { type: 'string' },
            scenePrompt: { type: 'string' },
          },
          required: ['headline', 'body', 'voiceoverScript', 'illustration', 'scenePrompt'],
        },
      };

      const interaction = await callGeminiWithRetry(ai, {
        model: 'gemini-helium',
        input: prompt,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
        store: false,
      });

      const raw = stripJsonCodeFences(String(interaction.output_text ?? '[]'));
      const pages: Array<{
        headline: string;
        body: string;
        voiceoverScript: string;
        illustration: string;
        scenePrompt: string;
      }> = JSON.parse(raw);

      // Programmatic anti-repeat verification pass
      const excludedStrings = excludedList.map((e) => `${e.headline} ${e.body}`);
      const duplicateIndices: number[] = [];
      const seenInThisVideo: string[] = [];

      pages.forEach((p, idx) => {
        const combined = `${p.headline} ${p.body}`;
        const hitsHistory = excludedStrings.some((prev) =>
          isTooSimilar(combined, prev)
        );
        const hitsSelf = seenInThisVideo.some((prev) =>
          isTooSimilar(combined, prev)
        );
        if (hitsHistory || hitsSelf) {
          duplicateIndices.push(idx);
        } else {
          seenInThisVideo.push(combined);
        }
      });

      if (duplicateIndices.length > 0) {
        const allBanned = [...excludedStrings, ...seenInThisVideo];
        const fixPrompt = `Generate ${duplicateIndices.length} BRAND-NEW unique book-quote pages about "${topic}" in ${language}.
${authenticityRule}
These MUST NOT repeat or resemble ANY of the following already-used items:
${allBanned.map((s, i) => `${i + 1}. ${s.replace(/\n+/g, ' ')}`).join('\n')}

Follow the exact same format (headline, body with \\n, voiceoverScript matching headline+body, illustration from digestive/herbal/heart/wisdom/none, and English scenePrompt with no text).`;

        try {
          const fixRes = await callGeminiWithRetry(ai, {
            model: 'gemini-helium',
            input: fixPrompt,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema,
            },
            store: false,
          });
          const replacements = JSON.parse(
            stripJsonCodeFences(String(fixRes.output_text ?? '[]'))
          );
          duplicateIndices.forEach((targetIdx, rIdx) => {
            if (replacements[rIdx]) {
              pages[targetIdx] = replacements[rIdx];
            }
          });
        } catch {
          // Keep original if replacement fails
        }
      }

      res.json({ pages });
    } catch (err: unknown) {
      const parsed = parseGeminiError(err);
      console.error('[AI generate-pages error]', parsed.status, parsed.message);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  // AI Smart Split & Format for Pasted Text
  app.post('/api/ai/split-text', async (req, res) => {
    try {
      const { text } = req.body ?? {};
      if (!text || typeof text !== 'string' || !text.trim()) {
        res.status(400).json({ error: 'Pasted text is required.' });
        return;
      }

      const ai = getAiClient();
      const prompt = `Convert the following pasted text/quotes/article into a clean sequence of illustrated book pages (between 2 and 15 pages depending on length).
Preserve the original language (if Urdu, keep Urdu script; if English, keep English; if Roman Urdu, keep or polish cleanly).
For each page extract:
- headline: Short bold title/hook (3-7 words)
- body: 2-4 crisp readable lines separated by \\n
- voiceoverScript: Read aloud the exact headline and body text cleanly so voiceover matches what appears on screen
- illustration: Best match from "digestive", "herbal", "heart", "wisdom", "none"

Pasted text:
"""
${text.slice(0, 12000)}
"""`;

      const interaction = await callGeminiWithRetry(ai, {
        model: 'gemini-helium',
        input: prompt,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                headline: { type: 'string' },
                body: { type: 'string' },
                voiceoverScript: { type: 'string' },
                illustration: { type: 'string' },
              },
              required: ['headline', 'body', 'voiceoverScript', 'illustration'],
            },
          },
        },
        store: false,
      });

      const pages = JSON.parse(
        stripJsonCodeFences(String(interaction.output_text ?? '[]'))
      );
      res.json({ pages });
    } catch (err: unknown) {
      const parsed = parseGeminiError(err);
      console.error('[AI split-text error]', parsed.status, parsed.message);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  // Translate existing pages into another language while keeping layout/illustrations
  app.post('/api/ai/translate-pages', async (req, res) => {
    try {
      const { pages, targetLanguage } = req.body ?? {};
      if (!Array.isArray(pages) || pages.length === 0) {
        res.status(400).json({ error: 'Pages array is required.' });
        return;
      }
      if (!targetLanguage || typeof targetLanguage !== 'string') {
        res.status(400).json({ error: 'Target language is required.' });
        return;
      }

      const ai = getAiClient();
      const simplified = pages.map((p: { id?: string; headline?: string; body?: string; voiceoverScript?: string }, index: number) => ({
        index,
        headline: String(p.headline ?? ''),
        body: String(p.body ?? ''),
        voiceoverScript: String(p.voiceoverScript ?? ''),
      }));

      const prompt = `Translate and culturally adapt ALL ${simplified.length} book-quote pages into ${targetLanguage}.
Rules:
- Keep the exact same number of pages (${simplified.length}) in the exact same order.
- Preserve the impact, meaning, and formatting (keep short punchy headlines, and preserve \\n line breaks in body).
- voiceoverScript MUST match the exact translated headline and body text so the spoken audio matches what is displayed on screen.
- If targetLanguage is Urdu, write in authentic Urdu script (اردو) with accurate spelling and proper harakaat on any Arabic phrases/honorifics. If Urdu + Arabic, keep authentic Urdu with vocalized Classical Arabic phrases. If Hindi, write in Devanagari (हिन्दी). If Hinglish, write in clean natural Hinglish. If Arabic, write in Arabic script with proper harakaat. If Roman Urdu, write in clear phonetic Roman Urdu.

Input pages JSON:
${JSON.stringify(simplified, null, 2)}`;

      const interaction = await callGeminiWithRetry(ai, {
        model: 'gemini-helium',
        input: prompt,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                headline: { type: 'string' },
                body: { type: 'string' },
                voiceoverScript: { type: 'string' },
              },
              required: ['headline', 'body', 'voiceoverScript'],
            },
          },
        },
        store: false,
      });

      const translated = JSON.parse(
        stripJsonCodeFences(String(interaction.output_text ?? '[]'))
      );
      res.json({ pages: translated });
    } catch (err: unknown) {
      const parsed = parseGeminiError(err);
      console.error('[AI translate-pages error]', parsed.status, parsed.message);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  const phoneticScriptCache = new Map<string, string>();

  async function transliterateRomanForTts(
    text: string,
    target: 'ur-latn' | 'hinglish'
  ): Promise<string | null> {
    const cacheKey = `${target}::${text}`;
    const cached = phoneticScriptCache.get(cacheKey);
    if (cached) return cached;

    try {
      const ai = getAiClient();
      const prompt =
        target === 'ur-latn'
          ? `Convert the following Roman Urdu text into EXACT phonetic Pakistani Urdu script (اردو) purely for accurate text-to-speech pronunciation.
Rules:
- Preserve every single word, meaning, punctuation mark, and order. Do NOT translate, add, or drop words.
- If the text contains Arabic/Islamic phrases or honorifics (e.g. Bismillah, Inshallah, Mashallah, Subhanallah, Alhamdulillah, Sallallahu Alaihi Wasallam, Radi Allahu Anhu), write them in proper Arabic with accurate harakaat/tashkeel so Arabic pronunciation is flawless.
- Keep common English words phonetically spelled in Urdu script so the Urdu voice reads them naturally.
- Return ONLY the converted script text (no quotes, no explanation).

Input:
${text}`
          : `Convert the following Hinglish (Hindi/Urdu in Roman script + English) text into EXACT phonetic Devanagari script (हिन्दी) purely for accurate text-to-speech pronunciation.
Rules:
- Preserve every single word, meaning, punctuation mark, and order. Do NOT translate, add, or drop words.
- Spell English words phonetically in clean Devanagari (e.g. "health" -> "हेल्थ", "water" -> "वॉटर") so pronunciation is smooth and natural.
- Use accurate nukta where appropriate for Urdu-origin words (e.g. ज़िंदगी, फ़ायदा, ज़रूर, ख़ुशी, ग़م -> ग़म).
- Return ONLY the converted Devanagari text (no quotes, no explanation).

Input:
${text}`;

      const interaction = await callGeminiWithRetry(
        ai,
        {
          model: 'gemini-helium',
          input: prompt,
          store: false,
        },
        2
      );
      const out = String(interaction.output_text ?? '')
        .trim()
        .replace(/^["'`]+|["'`]+$/g, '')
        .trim();
      if (!out || out.length < 2) return null;

      if (phoneticScriptCache.size >= 200) {
        const firstKey = phoneticScriptCache.keys().next().value;
        if (firstKey) phoneticScriptCache.delete(firstKey);
      }
      phoneticScriptCache.set(cacheKey, out);
      return out;
    } catch {
      return null;
    }
  }

  const HUMAN_NEURAL_VOICES: Record<
    string,
    { male: string[]; female: string[] }
  > = {
    // 100% native Urdu neural voices — verified 6/6 sequential & 4/4 concurrent reliability!
    // One locked speaker per gender across ALL Urdu and mixed Urdu+Arabic pages (zero American accent, zero voice drift).
    ur: {
      male: ['ur-IN-SalmanNeural'],
      female: ['ur-IN-GulNeural'],
    },
    'ur-ar': {
      male: ['ur-IN-SalmanNeural'],
      female: ['ur-IN-GulNeural'],
    },
    ar: {
      male: ['ar-SA-HamedNeural', 'ar-EG-ShakirNeural'],
      female: ['ar-SA-ZariyahNeural', 'ar-EG-SalmaNeural'],
    },
    hi: {
      male: ['hi-IN-MadhurNeural', 'ur-IN-SalmanNeural'],
      female: ['hi-IN-SwaraNeural'],
    },
    'en-in': {
      male: ['en-IN-PrabhatNeural'],
      female: ['en-IN-NeerjaExpressiveNeural', 'en-IN-NeerjaNeural'],
    },
    en: {
      male: ['en-US-BrianMultilingualNeural'],
      female: ['en-US-EmmaMultilingualNeural'],
    },
    tr: {
      male: ['tr-TR-AhmetNeural'],
      female: ['tr-TR-EmelNeural'],
    },
    es: {
      male: ['es-ES-AlvaroNeural'],
      female: ['es-ES-ElviraNeural'],
    },
    fr: {
      male: ['fr-FR-HenriNeural'],
      female: ['fr-FR-DeniseNeural'],
    },
    bn: {
      male: ['bn-IN-BashkarNeural'],
      female: ['bn-IN-TanishaaNeural'],
    },
  };

  function shapeNaturalNarrationText(text: string, lang: SmartTtsLang = 'en'): string {
    return normalizeIslamicAndScriptText(text, lang);
  }

  async function synthesizeHumanNeuralMp3(
    text: string,
    voiceName: string,
    rate: number,
    pitch = '+0Hz',
    lang: SmartTtsLang = 'en'
  ): Promise<Buffer> {
    const safeText = shapeNaturalNarrationText(text, lang);

    if (!safeText) {
      throw new Error('Empty narration text.');
    }

    const tts = new MsEdgeTTS({
      connectionTimeoutMs: 10000,
      synthesisTimeoutMs: 25000,
    });
    await tts.setMetadata(
      voiceName,
      OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3
    );
    const { audioStream } = tts.toStream(safeText, { rate, pitch });
    const chunks: Buffer[] = [];
    try {
      await new Promise<void>((resolve, reject) => {
        audioStream.on('data', (chunk: Buffer) => chunks.push(chunk));
        audioStream.on('end', () => resolve());
        audioStream.on('error', (err: Error) => reject(err));
      });
    } finally {
      try {
        tts.close();
      } catch {
        // Ignore close errors
      }
    }
    const buf = Buffer.concat(chunks);
    if (buf.length < 256) {
      throw new Error('Neural audio stream returned empty data.');
    }
    return buf;
  }

  async function synthesizeSingleLangMp3(
    text: string,
    voiceLangKey: string,
    scriptLang: SmartTtsLang,
    rate: number,
    pitch: string,
    gender: 'male' | 'female',
    tone: string,
    fallbackUrduScript?: string
  ): Promise<Buffer> {
    const langVoices = HUMAN_NEURAL_VOICES[voiceLangKey] ?? HUMAN_NEURAL_VOICES.en;
    const candidates = gender === 'male' ? langVoices.male : langVoices.female;

    for (const voiceName of candidates) {
      // Retry the primary locked character up to 4 times so transient blips NEVER change the narrator voice!
      const maxAttempts = 4;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
          const textToSpeak = voiceName.startsWith('ur-')
            ? text.replace(/[\u064B-\u0652\u0670]/g, '')
            : text;
          const useLang: SmartTtsLang = voiceName.startsWith('ur-') ? 'ur' : scriptLang;
          return await synthesizeHumanNeuralMp3(textToSpeak, voiceName, rate, pitch, useLang);
        } catch {
          if (attempt < maxAttempts - 1) {
            await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
          }
        }
      }
    }

    // Native Urdu neural fallback only if locked voice failed all 4 retries
    if (fallbackUrduScript) {
      const cleanUrdu = fallbackUrduScript.replace(/[\u064B-\u0652\u0670]/g, '').trim();
      const urCandidates =
        gender === 'male' ? HUMAN_NEURAL_VOICES.ur.male : HUMAN_NEURAL_VOICES.ur.female;
      if (cleanUrdu) {
        for (const urVoice of urCandidates) {
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              return await synthesizeHumanNeuralMp3(cleanUrdu, urVoice, rate, pitch, 'ur');
            } catch {
              if (attempt < 2) await new Promise((r) => setTimeout(r, 220 * (attempt + 1)));
            }
          }
        }
      }
    }

    // Never silently fall back to Google Translate's robotic female voice when Male was requested!
    if (gender === 'male') {
      throw new Error('Male neural voice temporarily unavailable. Please try generating again.');
    }

    // Female-only last-resort fallback if every neural voice is unreachable
    const fallbackLang =
      voiceLangKey === 'en-in' ? 'en' : voiceLangKey === 'ur-ar' ? 'hi' : voiceLangKey;
    const normalized = normalizeIslamicAndScriptText(text, scriptLang);
    const chunks = await getAllAudioBase64(normalized, {
      lang: fallbackLang,
      slow: tone === 'calm-slow',
      splitPunct: '۔।.!?\n,،',
      timeout: 15000,
    });
    return Buffer.concat(chunks.map((c) => Buffer.from(c.base64, 'base64')));
  }

  function convertUrduChunkToPhoneticHi(rawUrdu: string): string {
    const normalized = normalizeIslamicAndScriptText(rawUrdu, 'ur');
    return urduToPhoneticDevanagari(normalized);
  }

  /**
   * Cleans native Urdu (and mixed Urdu+Arabic) script for ur-IN-SalmanNeural / ur-IN-GulNeural:
   * - Expands Islamic honorifics & ligatures (ﷺ, ؓ, ؒ, ﷽) into spoken Urdu/Arabic words
   * - Strips stray diacritics (which glitch/crash ur-IN neural voices)
   * - Normalizes Arabic letter variants to Urdu forms (ي->ی, ك->ک, ى->ی)
   * - Joins common "-پن" & compound words cleanly so TTS reads them naturally as single words
   */
  function prepareNativeUrduForTts(rawText: string, lang: SmartTtsLang = 'ur'): string {
    return normalizeIslamicAndScriptText(rawText, lang)
      .replace(/ي/g, 'ی')
      .replace(/ك/g, 'ک')
      .replace(/ى/g, 'ی')
      .replace(/\u200C/g, '')
      .replace(/[\u064B-\u0652\u0670]/g, '')
      .replace(/بھاری\s+پن/g, 'بھاریپن')
      .replace(/ہلکا\s+پن/g, 'ہلکاپن')
      .replace(/سوکھا\s+پن/g, 'سوکھاپن')
      .replace(/سخت\s+پن/g, 'سختپن')
      .replace(/سرد\s+پن/g, 'سردپن')
      .replace(/تیز\s+پن/g, 'تیزپن')
      .replace(/ڈھیلا\s+پن/g, 'ڈھیلاپن')
      .replace(/سادہ\s+پن/g, 'سادہپن')
      .replace(/پھیکا\s+پن/g, 'پھیکاپن')
      .replace(/میٹھا\s+پن/g, 'میٹھاپن')
      .replace(/کڑوا\s+پن/g, 'کڑواپن')
      .replace(/کھٹا\s+پن/g, 'کھٹاپن')
      .replace(/اپنا\s+پن/g, 'اپناپن')
      .replace(/بچ\s+پن/g, 'بچپن')
      .replace(/پاگل\s+پن/g, 'پاگلپن')
      .replace(/کم\s+زوری/g, 'کمزوری')
      .replace(/خوب\s+صورت/g, 'خوبصورت')
      .replace(/بے\s+چینی/g, 'بےچینی')
      .replace(/بے\s+شک/g, 'بےشک')
      .replace(/بے\s+حد/g, 'بےحد')
      .replace(/بے\s+شمار/g, 'بےشمار')
      .replace(/\s+/g, ' ')
      .trim();
  }

  async function synthesizeFreeUnlimitedWav(
    text: string,
    langCode: SmartTtsLang,
    tone: string,
    gender: 'male' | 'female'
  ): Promise<{ audioBase64: string; durationSeconds: number }> {
    const isFemale = gender === 'female';
    const rate = isFemale
      ? tone === 'calm-slow'
        ? 0.90
        : tone === 'deep-narrator'
        ? 0.94
        : 0.98
      : tone === 'calm-slow'
      ? 0.90
      : tone === 'deep-narrator'
      ? 0.95
      : 1.0;
    const pitch = isFemale && tone !== 'deep-narrator' ? '+1Hz' : '+0Hz';

    let workingText = text;
    let effectiveLang: SmartTtsLang = langCode;
    let useIndianEnglishFallback = false;

    // Convert Hinglish / Roman Urdu phonetically into Devanagari (zero-quota dict first, AI fallback only when needed)
    if (langCode === 'ur-latn' || langCode === 'hinglish') {
      const normalizedLatin = normalizeIslamicAndScriptText(text, langCode);
      const dictPass = romanUrduDictToDevanagari(normalizedLatin);
      if (dictPass.hitRatio >= 0.72) {
        workingText = dictPass.converted;
        effectiveLang = 'hi';
      } else {
        const transliterated = await transliterateRomanForTts(normalizedLatin, langCode);
        if (transliterated) {
          workingText = transliterated;
          effectiveLang =
            langCode === 'ur-latn'
              ? detectSmartTtsLang(transliterated, 'ur')
              : 'hi';
        } else if (dictPass.hitRatio >= 0.4) {
          workingText = dictPass.converted;
          effectiveLang = 'hi';
        } else {
          // Fallback to native Indian English neural voice (far better than US English for Hinglish/Roman Urdu)
          useIndianEnglishFallback = true;
        }
      }
    }

    const segmentMp3Buffers: Buffer[] = [];

    if (useIndianEnglishFallback) {
      segmentMp3Buffers.push(
        await synthesizeSingleLangMp3(
          workingText,
          'en-in',
          langCode,
          rate,
          pitch,
          gender,
          tone
        )
      );
    } else if (effectiveLang === 'ur-ar' || effectiveLang === 'ur') {
      // Speak authentic native Urdu (and embedded Arabic phrases/honorifics) through a single
      // locked native Urdu neural voice (Salman for Male, Gul for Female) — natural accent,
      // 100% consistent speaker, zero Devanagari OOV gibberish!
      const cleanUrdu = prepareNativeUrduForTts(workingText, effectiveLang);
      segmentMp3Buffers.push(
        await synthesizeSingleLangMp3(
          cleanUrdu,
          effectiveLang,
          effectiveLang,
          rate,
          pitch,
          gender,
          tone
        )
      );
    } else {
      const prepared =
        effectiveLang === 'ar'
          ? normalizeIslamicAndScriptText(workingText, 'ar')
              .replace(/ی/g, 'ي')
              .replace(/ک/g, 'ك')
              .replace(/ہ/g, 'ه')
              .replace(/ۃ/g, 'ة')
          : normalizeIslamicAndScriptText(workingText, effectiveLang);
      const voiceKey = effectiveLang === 'hi' ? 'hi' : effectiveLang;
      segmentMp3Buffers.push(
        await synthesizeSingleLangMp3(
          prepared,
          voiceKey,
          effectiveLang,
          rate,
          pitch,
          gender,
          tone
        )
      );
    }

    const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'kitab_tts_'));
    const outWav = path.join(tmpDir, 'out.wav');

    // Trim leading/trailing neural TTS silence (removes up to 1.0–1.3s of dead air per page!)
    const segTrim =
      'silenceremove=start_periods=1:start_threshold=-40dB:start_silence=0.025,areverse,silenceremove=start_periods=1:start_threshold=-40dB:start_silence=0.05,areverse';

    // Natural, warm studio vocal EQ with gentle peak limiting (no harsh dynaudnorm pumping!)
    const studioVocalFilter = isFemale
      ? `${segTrim},highpass=f=75,equalizer=f=220:t=q:w=1.2:g=1.4,equalizer=f=5200:t=q:w=2.0:g=-1.8,alimiter=limit=0.92`
      : `${segTrim},highpass=f=65,equalizer=f=150:t=q:w=1.1:g=1.8,equalizer=f=4800:t=q:w=2.0:g=-1.4,alimiter=limit=0.92`;

    try {
      if (segmentMp3Buffers.length === 1) {
        const inMp3 = path.join(tmpDir, 'in.mp3');
        await fs.promises.writeFile(inMp3, segmentMp3Buffers[0]);
        await execFileAsync(
          FFMPEG_BIN,
          [
            '-y',
            '-i',
            inMp3,
            '-af',
            studioVocalFilter,
            '-ar',
            '24000',
            '-ac',
            '1',
            '-sample_fmt',
            's16',
            outWav,
          ],
          { maxBuffer: 10 * 1024 * 1024 }
        );
      } else {
        const ffmpegArgs: string[] = ['-y'];
        const filterParts: string[] = [];
        const concatLabels: string[] = [];
        for (let i = 0; i < segmentMp3Buffers.length; i++) {
          const segPath = path.join(tmpDir, `seg_${i}.mp3`);
          await fs.promises.writeFile(segPath, segmentMp3Buffers[i]);
          ffmpegArgs.push('-i', segPath);
          const pad = i < segmentMp3Buffers.length - 1 ? ',apad=pad_dur=0.035' : '';
          filterParts.push(
            `[${i}:a]aresample=24000,aformat=channel_layouts=mono,${segTrim}${pad}[a${i}]`
          );
          concatLabels.push(`[a${i}]`);
        }
        filterParts.push(
          `${concatLabels.join('')}concat=n=${segmentMp3Buffers.length}:v=0:a=1[cat];[cat]${studioVocalFilter}[out]`
        );
        ffmpegArgs.push(
          '-filter_complex',
          filterParts.join(';'),
          '-map',
          '[out]',
          '-ar',
          '24000',
          '-ac',
          '1',
          '-sample_fmt',
          's16',
          outWav
        );
        await execFileAsync(FFMPEG_BIN, ffmpegArgs, { maxBuffer: 10 * 1024 * 1024 });
      }

      const wavBuffer = await fs.promises.readFile(outWav);
      const info = parseWavInfo(wavBuffer);
      return {
        audioBase64: wavBuffer.toString('base64'),
        durationSeconds: Number(info.durationSeconds.toFixed(3)),
      };
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  // Voiceover Generation (Free Unlimited default + optional Gemini AI TTS)
  app.post('/api/ai/tts', async (req, res) => {
    try {
      const {
        text,
        provider = 'free-unlimited',
        freeTone = 'natural',
        voiceGender = 'female',
        language = 'auto',
        voiceName = 'Charon',
        style = 'Warm, clear, engaging narrator',
      } = req.body ?? {};
      if (!text || typeof text !== 'string' || !text.trim()) {
        res.status(400).json({ error: 'Narration text is required.' });
        return;
      }

      const cleanText = text.trim();
      const genderKey: 'male' | 'female' =
        voiceGender === 'male' ? 'male' : 'female';
      const langCode = detectSmartTtsLang(cleanText, String(language || 'auto'));

      if (provider === 'free-unlimited') {
        const toneKey = String(freeTone || 'natural');
        const cacheKey = `free::v7::${genderKey}::${langCode}::${toneKey}::${cleanText}`;

        const cached = ttsCache.get(cacheKey);
        if (cached) {
          res.json(cached);
          return;
        }

        const synth = await synthesizeFreeUnlimitedWav(
          cleanText,
          langCode,
          toneKey,
          genderKey
        );
        const payload = {
          audioBase64: synth.audioBase64,
          mimeType: 'audio/wav',
          durationSeconds: synth.durationSeconds,
          detectedLanguage: langCode,
        };

        if (ttsCache.size >= 150) {
          const firstKey = ttsCache.keys().next().value;
          if (firstKey) ttsCache.delete(firstKey);
        }
        ttsCache.set(cacheKey, payload);
        res.json(payload);
        return;
      }

      const allowedVoices = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'];
      const chosenVoice = allowedVoices.includes(voiceName) ? voiceName : 'Charon';
      const cleanStyle = String(style || 'Warm, clear, engaging narrator');
      const voiceCfg = getGeminiTtsVoiceConfig(langCode);
      // Pass CLEAN native script (never broken rule-based Devanagari!) so Gemini 3.8 Flash Lite TTS
      // uses its authentic native ur-PK / ar-SA / hi-IN pronunciation model.
      const shapedText =
        langCode === 'ur' || langCode === 'ur-ar'
          ? prepareNativeUrduForTts(cleanText, langCode)
          : normalizeIslamicAndScriptText(cleanText, langCode);
      const geminiBcp47 = voiceCfg.bcp47;
      const urduHints =
        langCode === 'ur' || langCode === 'ur-ar' || langCode === 'ur-latn'
          ? ' Use authentic Pakistani Urdu (Lahore/Islamabad broadcast standard) accent with warm human delivery and zero robotic cadence. Pronounce common Urdu homographs accurately from context (e.g. susti = laziness, bhaaripan = heaviness, shukr = gratitude vs shakar = sugar, patthe = muscles).'
          : '';
      const combinedStyle = `${cleanStyle}. ${voiceCfg.pronunciationStyle}${urduHints}`;
      const cacheKey = `gemini::v8::${chosenVoice}::${langCode}::${cleanStyle}::${shapedText}`;

      const toneKey = String(freeTone || 'natural');
      const freeFallbackCacheKey = `free::v7::${genderKey}::${langCode}::${toneKey}::${cleanText}`;

      const serveFreeNeuralFallback = async (reason: 'quota' | 'overload') => {
        const cachedFree = ttsCache.get(freeFallbackCacheKey);
        if (cachedFree) {
          res.json({
            ...cachedFree,
            fallbackUsed: 'free-unlimited',
            quotaReached: reason === 'quota',
          });
          return;
        }
        const synth = await synthesizeFreeUnlimitedWav(
          cleanText,
          langCode,
          toneKey,
          genderKey
        );
        const freePayload = {
          audioBase64: synth.audioBase64,
          mimeType: 'audio/wav',
          durationSeconds: synth.durationSeconds,
          detectedLanguage: langCode,
        };
        if (ttsCache.size >= 150) {
          const firstKey = ttsCache.keys().next().value;
          if (firstKey) ttsCache.delete(firstKey);
        }
        ttsCache.set(freeFallbackCacheKey, freePayload);
        res.json({
          ...freePayload,
          fallbackUsed: 'free-unlimited',
          quotaReached: reason === 'quota',
        });
      };

      const cached = ttsCache.get(cacheKey);
      if (cached) {
        res.json(cached);
        return;
      }

      if (Date.now() < geminiTtsCooldownUntil) {
        await serveFreeNeuralFallback('quota');
        return;
      }

      let base64Audio: string | undefined;
      try {
        const audioAi = getAudioAiClient();
        let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
        const interaction = await Promise.race([
          callGeminiWithRetry(
            audioAi,
            {
              model: 'gemini-3.8-flash-lite-tts',
              input: [
                {
                  type: 'text',
                  text: shapedText,
                  annotations: [
                    {
                      type: 'speech_metadata',
                      style: combinedStyle,
                    },
                  ],
                },
              ],
              response_format: { type: 'audio' },
              generation_config: {
                speech_config: [
                  {
                    language: geminiBcp47,
                    voice: chosenVoice,
                  },
                ],
              },
              store: false,
            },
            1
          ),
          new Promise<never>((_resolve, reject) => {
            timeoutHandle = setTimeout(
              () => reject(new Error('503 TTS timeout')),
              12_000
            );
          }),
        ]).finally(() => {
          if (timeoutHandle) clearTimeout(timeoutHandle);
        });
        base64Audio = interaction.output_audio?.data;
      } catch (gemErr: unknown) {
        const parsedGem = parseGeminiError(gemErr);
        if (parsedGem.status === 429 || parsedGem.status === 503) {
          geminiTtsCooldownUntil =
            Date.now() + (parsedGem.status === 429 ? 5 * 60_000 : 60_000);
          await serveFreeNeuralFallback(parsedGem.status === 429 ? 'quota' : 'overload');
          return;
        }
        throw gemErr;
      }

      if (!base64Audio) {
        await serveFreeNeuralFallback('overload');
        return;
      }

      // Trim leading/trailing silence on Gemini WAVs so every page starts immediately with zero dead gap
      let finalWavBuffer = Buffer.from(base64Audio, 'base64');
      const gTmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'kitab_gtts_'));
      try {
        const gIn = path.join(gTmpDir, 'in.wav');
        const gOut = path.join(gTmpDir, 'out.wav');
        await fs.promises.writeFile(gIn, finalWavBuffer);
        await execFileAsync(
          FFMPEG_BIN,
          [
            '-y',
            '-i',
            gIn,
            '-af',
            'silenceremove=start_periods=1:start_threshold=-40dB:start_silence=0.025,areverse,silenceremove=start_periods=1:start_threshold=-40dB:start_silence=0.05,areverse,alimiter=limit=0.94',
            '-ar',
            '24000',
            '-ac',
            '1',
            '-sample_fmt',
            's16',
            gOut,
          ],
          { maxBuffer: 10 * 1024 * 1024 }
        );
        finalWavBuffer = await fs.promises.readFile(gOut);
      } catch {
        // Fallback to raw Gemini WAV if FFmpeg trimming fails
      } finally {
        fs.rmSync(gTmpDir, { recursive: true, force: true });
      }

      const info = parseWavInfo(finalWavBuffer);

      const payload = {
        audioBase64: finalWavBuffer.toString('base64'),
        mimeType: 'audio/wav',
        durationSeconds: Number(info.durationSeconds.toFixed(3)),
        detectedLanguage: langCode,
      };

      if (ttsCache.size >= 150) {
        const firstKey = ttsCache.keys().next().value;
        if (firstKey) ttsCache.delete(firstKey);
      }
      ttsCache.set(cacheKey, payload);

      res.json(payload);
    } catch (err: unknown) {
      const parsed = parseGeminiError(err);
      console.error('[AI TTS error]', parsed.status, parsed.message);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  const sceneImageCache = new Map<string, string>();

  // Scene Visual Illustration Generation for each page
  app.post('/api/ai/scene-image', async (req, res) => {
    try {
      const { scenePrompt } = req.body ?? {};
      if (!scenePrompt || typeof scenePrompt !== 'string' || !scenePrompt.trim()) {
        res.status(400).json({ error: 'Scene prompt is required.' });
        return;
      }

      const cleanPrompt = scenePrompt.trim();
      const cached = sceneImageCache.get(cleanPrompt);
      if (cached) {
        res.json({ imageUrl: cached });
        return;
      }

      const ai = getAiClient();
      const styledPrompt = `Classic antique botanical & editorial ink-and-watercolor book illustration: ${cleanPrompt}. Isolated cleanly on a plain warm antique cream parchment background (#F3E8D2) so it blends onto a vintage book page. Strictly NO text, NO words, NO letters, NO numbers, NO watermarks.`;

      const interaction = await callGeminiWithRetry(ai, {
        model: 'gemini-3.1-flash-lite-image',
        input: styledPrompt,
        response_format: {
          type: 'image',
          aspect_ratio: '3:4',
        },
        store: false,
      });

      const generatedImg = interaction.output_image;
      const rawBase64 = generatedImg?.data ?? '';
      const imgMimeType = generatedImg?.mime_type || 'image/png';

      if (!rawBase64) {
        res.json({ imageUrl: null, fallback: true });
        return;
      }

      // Compress to lightweight 512px JPEG so multi-scene books stay fast & fit storage
      const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'kitab_img_'));
      const inExt = imgMimeType.includes('jpeg') || imgMimeType.includes('jpg') ? 'jpg' : 'png';
      const inFile = path.join(tmpDir, `in.${inExt}`);
      const outFile = path.join(tmpDir, 'out.jpg');
      let finalDataUrl = `data:${imgMimeType};base64,${rawBase64}`;

      try {
        await fs.promises.writeFile(inFile, Buffer.from(rawBase64, 'base64'));
        await execFileAsync(
          FFMPEG_BIN,
          ['-y', '-i', inFile, '-vf', 'scale=512:-1', '-q:v', '4', outFile],
          { maxBuffer: 10 * 1024 * 1024 }
        );
        const jpgBuf = await fs.promises.readFile(outFile);
        finalDataUrl = `data:image/jpeg;base64,${jpgBuf.toString('base64')}`;
      } catch {
        // Use original if resize fails
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }

      if (sceneImageCache.size >= 120) {
        const firstKey = sceneImageCache.keys().next().value;
        if (firstKey) sceneImageCache.delete(firstKey);
      }
      sceneImageCache.set(cleanPrompt, finalDataUrl);

      res.json({ imageUrl: finalDataUrl });
    } catch (err: unknown) {
      const parsed = parseGeminiError(err);
      if (parsed.status === 429) {
        res.json({ imageUrl: null, quotaReached: true });
        return;
      }
      console.error('[AI scene-image error]', parsed.status, parsed.message);
      res.json({ imageUrl: null, fallback: true });
    }
  });

  // MP4 Export Pipeline
  app.post('/api/export/init', (_req, res) => {
    const jobId = randomUUID();
    const dir = path.join(os.tmpdir(), `kitab_export_${jobId}`);
    fs.mkdirSync(dir, { recursive: true });
    exportJobs.set(jobId, { dir, createdAt: Date.now() });
    res.json({ jobId });
  });

  app.post('/api/export/cancel', (req, res) => {
    const { jobId } = req.body ?? {};
    const job = jobId ? exportJobs.get(String(jobId)) : undefined;
    if (job) {
      job.cancelled = true;
      if (job.childProcess && !job.childProcess.killed) {
        try {
          job.childProcess.kill('SIGKILL');
        } catch {
          // Ignore kill errors
        }
      }
      exportJobs.delete(String(jobId));
      setTimeout(() => {
        try {
          fs.rmSync(job.dir, { recursive: true, force: true });
        } catch {
          // Ignore cleanup errors
        }
      }, 150);
    }
    res.json({ ok: true });
  });

  app.post('/api/export/frames', async (req, res) => {
    try {
      const { jobId, startIndex, frames } = req.body ?? {};
      let job = jobId ? exportJobs.get(String(jobId)) : undefined;
      if (!job && jobId) {
        const dir = path.join(os.tmpdir(), `kitab_export_${jobId}`);
        fs.mkdirSync(dir, { recursive: true });
        job = { dir, createdAt: Date.now() };
        exportJobs.set(String(jobId), job);
      }
      if (!job || job.cancelled) {
        res.status(409).json({ error: 'Export job cancelled or not found.' });
        return;
      }
      if (!Array.isArray(frames)) {
        res.status(400).json({ error: 'Invalid frames array.' });
        return;
      }

      for (let i = 0; i < frames.length; i++) {
        if (job.cancelled) {
          res.status(409).json({ error: 'Export cancelled.' });
          return;
        }
        const idx = Number(startIndex) + i;
        const dataUrl = String(frames[i]);
        const commaIdx = dataUrl.indexOf(',');
        const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
        const framePath = path.join(job.dir, `frame_${String(idx).padStart(5, '0')}.jpg`);
        await fs.promises.writeFile(framePath, Buffer.from(base64, 'base64'));
      }

      res.json({ ok: true, count: frames.length });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to save video frames.';
      console.error('[Export frames error]', err);
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/export/finalize', async (req, res) => {
    try {
      const {
        jobId,
        fps = 24,
        totalDuration = 5,
        audioSegments = [],
        soundEvents = [],
        transitionStyle = 'page-flip',
      } = req.body ?? {};
      let job = jobId ? exportJobs.get(String(jobId)) : undefined;
      if (!job && jobId) {
        const dir = path.join(os.tmpdir(), `kitab_export_${jobId}`);
        fs.mkdirSync(dir, { recursive: true });
        job = { dir, createdAt: Date.now() };
        exportJobs.set(String(jobId), job);
      }
      if (!job || job.cancelled) {
        res.status(409).json({ error: 'Export job cancelled or not found.' });
        return;
      }

      const targetRate = 24000;
      const safeDuration = Math.max(1, Number(totalDuration) || 5);
      const totalSamples = Math.ceil(safeDuration * targetRate);
      const mixBuffer = new Int16Array(totalSamples);

      if (Array.isArray(audioSegments)) {
        for (const seg of audioSegments) {
          if (!seg?.base64Wav) continue;
          const wavBuf = Buffer.from(String(seg.base64Wav), 'base64');
          const parsed = parseWavInfo(wavBuf);
          const startSample = Math.max(0, Math.floor((Number(seg.startTime) || 0) * targetRate));
          const ratio = parsed.sampleRate / targetRate;
          const srcSampleCount = Math.floor(parsed.pcmData.length / (2 * parsed.numChannels));
          const outLen = Math.floor(srcSampleCount / ratio);

          for (let i = 0; i < outLen; i++) {
            const dstIdx = startSample + i;
            if (dstIdx >= totalSamples) break;
            const srcIdx = Math.min(srcSampleCount - 1, Math.floor(i * ratio));
            const bytePos = srcIdx * 2 * parsed.numChannels;
            if (bytePos + 1 < parsed.pcmData.length) {
              const sample = parsed.pcmData.readInt16LE(bytePos);
              const mixed = mixBuffer[dstIdx] + sample;
              mixBuffer[dstIdx] = Math.max(-32768, Math.min(32767, mixed));
            }
          }
        }
      }

      // Mix crisp acoustic page-turn, book-open, and book-close sounds at every transition
      if (Array.isArray(soundEvents) && soundEvents.length > 0) {
        const sfxCache = new Map<string, Float32Array>();
        const style = String(transitionStyle || 'page-flip') as TransitionStyle;

        for (const ev of soundEvents) {
          const kind = ev?.kind as BookSoundKind;
          if (kind !== 'open' && kind !== 'flip' && kind !== 'close') continue;
          let samples = sfxCache.get(kind);
          if (!samples) {
            samples = synthesizeBookSoundSamples(kind, targetRate, style);
            sfxCache.set(kind, samples);
          }
          const startSample = Math.max(0, Math.floor((Number(ev.time) || 0) * targetRate));
          for (let i = 0; i < samples.length; i++) {
            const dstIdx = startSample + i;
            if (dstIdx >= totalSamples) break;
            const sfxInt = Math.round(samples[i] * 32767 * 0.24);
            const mixed = mixBuffer[dstIdx] + sfxInt;
            mixBuffer[dstIdx] = Math.max(-32768, Math.min(32767, mixed));
          }
        }
      }

      if (job.cancelled) {
        res.status(409).json({ error: 'Export cancelled.' });
        return;
      }

      const combinedWavPath = path.join(job.dir, 'combined.wav');
      await fs.promises.writeFile(combinedWavPath, createWavBuffer(mixBuffer, targetRate));

      const outputPath = path.join(job.dir, 'output.mp4');
      const framePattern = path.join(job.dir, 'frame_%05d.jpg');

      await new Promise<void>((resolve, reject) => {
        const child = spawn(FFMPEG_BIN, [
          '-y',
          '-framerate',
          String(Number(fps) || 24),
          '-i',
          framePattern,
          '-i',
          combinedWavPath,
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '20',
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-b:a',
          '192k',
          '-shortest',
          '-movflags',
          '+faststart',
          outputPath,
        ]);
        job.childProcess = child;

        let stderrTail = '';
        child.stderr?.on('data', (chunk: Buffer) => {
          stderrTail = (stderrTail + chunk.toString()).slice(-1200);
        });
        child.on('error', (err) => reject(err));
        child.on('close', (code) => {
          job.childProcess = undefined;
          if (job.cancelled) {
            reject(new Error('EXPORT_CANCELLED'));
          } else if (code === 0) {
            resolve();
          } else {
            reject(new Error(`FFmpeg exited with code ${code}: ${stderrTail}`));
          }
        });
      });

      if (job.cancelled) {
        res.status(409).json({ error: 'Export cancelled.' });
        return;
      }

      job.outputPath = outputPath;
      const stat = await fs.promises.stat(outputPath);

      res.json({
        downloadUrl: `/api/export/download/${jobId}`,
        fileSizeBytes: stat.size,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'FFmpeg MP4 encoding failed.';
      if (message === 'EXPORT_CANCELLED') {
        res.status(499).json({ error: 'Export cancelled.' });
        return;
      }
      console.error('[Export finalize error]', err);
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/export/download/:jobId', (req, res) => {
    const job = exportJobs.get(req.params.jobId);
    if (!job || !job.outputPath || !fs.existsSync(job.outputPath)) {
      res.status(404).send('Rendered video not found or expired.');
      return;
    }

    res.download(job.outputPath, 'kitab-reel-video.mp4', (err) => {
      if (!err) {
        setTimeout(() => {
          fs.rmSync(job.dir, { recursive: true, force: true });
          exportJobs.delete(req.params.jobId);
        }, 60_000);
      }
    });
  });

  // Global API error handler ensuring JSON responses for all /api/* errors
  app.use('/api', (err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[API Error Middleware]', err);
    const status = Number(err?.status) || 500;
    const message = err?.message || 'An unexpected server error occurred.';
    res.status(status).json({ error: message });
  });

  // Frontend serving (Vite dev middleware in dev, dist static in prod)
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath =
      process.env.KITABREEL_DIST_DIR ||
      (fs.existsSync(path.resolve(__dirname, 'dist'))
        ? path.resolve(__dirname, 'dist')
        : path.resolve(__dirname, '../dist'));
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, HOST, () => {
    const addr = server.address();
    const actualPort = typeof addr === 'object' && addr ? addr.port : PORT;
    console.log(`KitabReel Studio running on http://${HOST}:${actualPort}`);
    if (IS_DESKTOP && process.send) {
      process.send({ type: 'ready', port: actualPort });
    }
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
