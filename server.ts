import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

function createTimeoutSignal(ms: number): { signal: AbortSignal; clear: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('REQUEST_TIMEOUT')), ms);
  return {
    signal: controller.signal,
    clear: () => clearTimeout(timer),
  };
}

function isAbortOrTimeoutError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('REQUEST_TIMEOUT') || msg.includes('AbortError') || msg.includes('aborted');
}

function isFatalApiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID');
}

function formatGeminiErrorResponse(err: unknown, prefix = '가사를 불러오지 못했습니다'): { errorStatus: number; error: string } {
  const message = err instanceof Error ? err.message : '요청 처리 중 오류가 발생했습니다.';
  if (message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')) {
    return {
      errorStatus: 403,
      error: 'API 키 권한이 유효하지 않습니다. Settings > Secrets 패널에서 GEMINI_API_KEY를 확인해 주세요.',
    };
  }
  if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
    return {
      errorStatus: 429,
      error: '요청 한도를 초과했습니다. 잠시 후 다시 시도해 주세요.',
    };
  }
  if (message.includes('503') || message.includes('UNAVAILABLE')) {
    return {
      errorStatus: 503,
      error: '현재 AI 서버에 요청이 일시적으로 몰려 지연되고 있습니다. 잠시 후 다시 시도해 주세요.',
    };
  }
  if (isAbortOrTimeoutError(err)) {
    return {
      errorStatus: 504,
      error: 'AI 응답 시간이 초과되었습니다. 다시 시도해 주세요.',
    };
  }
  return { errorStatus: 502, error: `${prefix}: ${message}` };
}

let primaryModelBusyUntil = 0;

async function generateContentWithRetry(
  params: Parameters<typeof ai.models.generateContent>[0],
  maxRetries = 0,
  primaryTimeoutMs = 7000,
  fallbackTimeoutMs = 20000
) {
  let lastError: unknown;
  const skipPrimary =
    params.model === 'gemini-4-hydrogen' && Date.now() < primaryModelBusyUntil;

  if (!skipPrimary) {
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      const attemptTimeout = createTimeoutSignal(
        params.model === 'gemini-3.5-flash-lite' ? fallbackTimeoutMs : primaryTimeoutMs
      );
      try {
        return await ai.models.generateContent({
          ...params,
          config: {
            ...(params.config || {}),
            abortSignal: attemptTimeout.signal,
          },
        });
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        const isUnavailable = msg.includes('503') || msg.includes('UNAVAILABLE');
        const isRateLimited = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
        const isTimedOut = isAbortOrTimeoutError(err);

        if (isRateLimited || isTimedOut || isUnavailable) {
          if (params.model === 'gemini-4-hydrogen') {
            primaryModelBusyUntil = Date.now() + 90 * 1000;
          }
          if (!isUnavailable || attempt >= maxRetries) {
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
          continue;
        }
        throw err;
      } finally {
        attemptTimeout.clear();
      }
    }
  }

  // Fallback to gemini-3.5-flash-lite (default MINIMAL thinking for fastest response)
  if (params.model !== 'gemini-3.5-flash-lite') {
    const restConfig = params.config ? { ...params.config } : undefined;
    if (restConfig && 'thinkingConfig' in restConfig) {
      delete restConfig.thinkingConfig;
    }
    for (let fbAttempt = 0; fbAttempt <= 1; fbAttempt += 1) {
      const fallbackTimeout = createTimeoutSignal(fallbackTimeoutMs);
      try {
        return await ai.models.generateContent({
          ...params,
          model: 'gemini-3.5-flash-lite',
          config: {
            ...(restConfig || {}),
            abortSignal: fallbackTimeout.signal,
          },
        });
      } catch (fbErr) {
        lastError = fbErr;
        const msg = fbErr instanceof Error ? fbErr.message : String(fbErr);
        const isUnavailable = msg.includes('503') || msg.includes('UNAVAILABLE');
        if (!isUnavailable || fbAttempt >= 1) {
          throw fbErr;
        }
        await new Promise((resolve) => setTimeout(resolve, 450));
      } finally {
        fallbackTimeout.clear();
      }
    }
  }

  throw lastError;
}

class TtlCache<T> {
  private readonly store = new Map<string, { value: T; expiresAt: number }>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;

  constructor(maxEntries = 50, ttlMs = 30 * 60 * 1000) {
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
  }

  get(key: string): T | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    // Refresh LRU order
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, { value, expiresAt: Date.now() + this.ttlMs });
  }
}

const lyricsCache = new TtlCache<Record<string, unknown>>(50, 30 * 60 * 1000);
const songFinderCache = new TtlCache<Record<string, unknown>>(50, 30 * 60 * 1000);
const inFlightLyrics = new Map<string, Promise<Record<string, unknown> | { errorStatus: number; error: string }>>();
const inFlightFinder = new Map<string, Promise<Record<string, unknown> | { errorStatus: number; error: string }>>();

function sanitizeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

let searchGroundingBlockedUntil = 0;

async function trySearchGroundedGenerate(contents: string, systemInstruction?: string, timeoutMs = 16000) {
  if (Date.now() < searchGroundingBlockedUntil) {
    return null;
  }

  const timeout = createTimeoutSignal(timeoutMs);
  try {
    return await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents,
      config: {
        tools: [{ googleSearch: {} }],
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        abortSignal: timeout.signal,
        ...(systemInstruction ? { systemInstruction } : {}),
      },
    });
  } catch (err) {
    if (isFatalApiError(err)) {
      throw err;
    }
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
      searchGroundingBlockedUntil = Date.now() + 45 * 1000;
    }
    return null;
  } finally {
    timeout.clear();
  }
}

interface OEmbedInfo {
  title?: string;
  author_name?: string;
  thumbnail_url?: string;
  description?: string;
  tags?: string[];
}

type ParsedMediaTarget =
  | { platform: 'youtube'; videoId: string; canonicalUrl: string }
  | { platform: 'nicovideo'; videoId: string; canonicalUrl: string };

function extractYouTubeVideoId(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
  const validHosts = [
    'youtube.com',
    'm.youtube.com',
    'music.youtube.com',
    'youtu.be',
    'youtube-nocookie.com',
  ];

  if (!validHosts.includes(host)) {
    return null;
  }

  if (host === 'youtu.be') {
    const seg = parsed.pathname.split('/').filter(Boolean)[0];
    return seg && /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
  }

  const vParam = parsed.searchParams.get('v');
  if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) {
    return vParam;
  }

  const parts = parsed.pathname.split('/').filter(Boolean);
  if (parts.length >= 2 && ['shorts', 'embed', 'live', 'v'].includes(parts[0])) {
    const candidate = parts[1];
    if (/^[a-zA-Z0-9_-]{11}$/.test(candidate)) {
      return candidate;
    }
  }

  return null;
}

function extractNiconicoVideoId(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (/^(sm|nm|so)\d{1,12}$/i.test(trimmed)) {
    return trimmed.toLowerCase();
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.replace(/^(www\.|sp\.|m\.)/, '').toLowerCase();
  if (!['nicovideo.jp', 'nico.ms', 'embed.nicovideo.jp'].includes(host)) {
    return null;
  }

  const parts = parsed.pathname.split('/').filter(Boolean);
  const watchIdPattern = /^(?:(?:sm|nm|so)\d{1,12}|\d{5,12})$/i;

  if (host === 'nico.ms') {
    const candidate = parts[0];
    return candidate && watchIdPattern.test(candidate)
      ? candidate.toLowerCase()
      : null;
  }

  const watchIdx = parts.findIndex((p) => p === 'watch');
  if (watchIdx !== -1 && parts[watchIdx + 1]) {
    const candidate = parts[watchIdx + 1];
    if (watchIdPattern.test(candidate)) {
      return candidate.toLowerCase();
    }
  }

  const direct = parts.find((p) => /^(sm|nm|so)\d{1,12}$/i.test(p));
  return direct ? direct.toLowerCase() : null;
}

function parseMediaTarget(rawUrl: string): ParsedMediaTarget | null {
  const nicoId = extractNiconicoVideoId(rawUrl);
  if (nicoId) {
    return {
      platform: 'nicovideo',
      videoId: nicoId,
      canonicalUrl: `https://www.nicovideo.jp/watch/${nicoId}`,
    };
  }

  const ytId = extractYouTubeVideoId(rawUrl);
  if (ytId) {
    return {
      platform: 'youtube',
      videoId: ytId,
      canonicalUrl: `https://www.youtube.com/watch?v=${ytId}`,
    };
  }

  return null;
}

async function fetchYouTubeOEmbed(videoId: string, timeoutMs = 2500): Promise<OEmbedInfo> {
  const canonical = `https://www.youtube.com/watch?v=${videoId}`;
  const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonical)}&format=json`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(endpoint, { signal: controller.signal });
    if (!res.ok) return {};
    const data = (await res.json()) as OEmbedInfo;
    return data;
  } catch {
    return {};
  } finally {
    clearTimeout(timer);
  }
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
}

function extractXmlTag(xml: string, tagName: string): string | undefined {
  const match = xml.match(new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i'));
  if (!match || !match[1]) return undefined;
  return decodeXmlEntities(match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim());
}

async function fetchNiconicoThumbInfo(videoId: string): Promise<OEmbedInfo> {
  const endpoint = `https://ext.nicovideo.jp/api/getthumbinfo/${encodeURIComponent(videoId)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);

  try {
    const res = await fetch(endpoint, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0',
      },
    });
    if (!res.ok) return {};
    const xml = await res.text();
    if (xml.includes('status="fail"')) return {};

    const title = extractXmlTag(xml, 'title');
    const author_name = extractXmlTag(xml, 'user_nickname') || extractXmlTag(xml, 'ch_name');
    const thumbnail_url = extractXmlTag(xml, 'thumbnail_url');
    const description = extractXmlTag(xml, 'description');

    const tagMatches = [...xml.matchAll(/<tag[^>]*>([\s\S]*?)<\/tag>/gi)];
    const tags = tagMatches
      .map((m) => decodeXmlEntities(m[1].trim()))
      .filter(Boolean)
      .slice(0, 10);

    const safeThumb = thumbnail_url
      ? thumbnail_url.replace(/^http:\/\//i, 'https://')
      : undefined;

    return {
      title,
      author_name,
      thumbnail_url: safeThumb,
      description: description ? description.slice(0, 400) : undefined,
      tags,
    };
  } catch {
    return {};
  } finally {
    clearTimeout(timer);
  }
}

const compactLyricsSchema = {
  type: Type.OBJECT,
  properties: {
    t: {
      type: Type.STRING,
      description: 'Clean official song title without clutter brackets.',
    },
    a: {
      type: Type.STRING,
      description: 'Performing artist, Vocaloid producer, or singer name.',
    },
    lang: {
      type: Type.STRING,
      description: 'Primary language in Korean with native script, e.g. "영어 (English)", "일본어 (日本語)", "한국어 (Korean)".',
    },
    ko: {
      type: Type.BOOLEAN,
      description: 'True only if the song lyrics are predominantly in Korean.',
    },
    note: {
      type: Type.STRING,
      description: 'One concise Korean sentence describing breathing flow or singing pronunciation tip.',
    },
    s: {
      type: Type.ARRAY,
      description: 'Complete ordered sections of the song (Verse 1, Pre-Chorus, Chorus, Verse 2, Bridge, Outro).',
      items: {
        type: Type.OBJECT,
        properties: {
          n: {
            type: Type.STRING,
            description: 'Section label such as "Intro", "Verse 1", "Pre-Chorus", "Chorus", "Verse 2", "Bridge", "Outro".',
          },
          l: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                ts: {
                  type: Type.STRING,
                  description: 'Optional approximate timestamp M:SS.',
                },
                p: {
                  type: Type.ARRAY,
                  description: 'Split each line into 1 to 3 singable breath phrases whenever there is a mid-line pause.',
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      o: {
                        type: Type.STRING,
                        description: 'Original lyric phrase in native script.',
                      },
                      r: {
                        type: Type.STRING,
                        description: 'Singable Korean Hangul phonetic pronunciation matching this phrase.',
                      },
                      k: {
                        type: Type.STRING,
                        description: 'Natural Korean translation of this exact phrase.',
                      },
                      b: {
                        type: Type.BOOLEAN,
                        description: 'True if singer takes a quick breath or pauses right after this phrase mid-line.',
                      },
                    },
                    required: ['o', 'r', 'k', 'b'],
                  },
                },
                b: {
                  type: Type.STRING,
                  description: 'Line-end breath pause: "none", "short", "long", or "stanza".',
                },
                bn: {
                  type: Type.STRING,
                  description: 'Optional short Korean cue when b is "long" or "stanza", e.g. "숨 고르기", "짧은 간주".',
                },
              },
              required: ['p', 'b'],
            },
          },
        },
        required: ['n', 'l'],
      },
    },
  },
  required: ['t', 'a', 'lang', 'ko', 's'],
};

const songFinderSchema = {
  type: Type.OBJECT,
  properties: {
    matches: {
      type: Type.ARRAY,
      description: '1 to 3 songs that match the provided lyrics snippet, ordered from best match to alternative matches.',
      items: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: 'Official song title.',
          },
          artist: {
            type: Type.STRING,
            description: 'Singer, band, or Vocaloid producer.',
          },
          originalLanguage: {
            type: Type.STRING,
            description: 'Language of the song in Korean, e.g. "일본어 (日本語)", "영어 (English)", "한국어 (Korean)".',
          },
          matchedLyric: {
            type: Type.STRING,
            description: 'Exact original lyric line(s) from the song matching the user query.',
          },
          matchedPronunciation: {
            type: Type.STRING,
            description: 'Phonetic reading of matchedLyric. For Japanese: hiragana furigana, romaji, and Korean Hangul pronunciation. For other foreign languages: Korean Hangul pronunciation.',
          },
          matchedMeaning: {
            type: Type.STRING,
            description: 'Natural Korean translation of the matched lyric line.',
          },
          confidenceNote: {
            type: Type.STRING,
            description: 'Concise 1-sentence explanation in Korean about why this song matches (including how phonetic or romaji input maps to the original lyric).',
          },
          links: {
            type: Type.ARRAY,
            description: 'Verified links to listen to or view this song (YouTube, Niconico, or official web links found in search). Only include real URLs found from search results; never invent video IDs.',
            items: {
              type: Type.OBJECT,
              properties: {
                label: {
                  type: Type.STRING,
                  description: 'Short Korean label such as "YouTube 공식 영상", "니코니코 동화", or source site title.',
                },
                platform: {
                  type: Type.STRING,
                  description: '"youtube", "nicovideo", or "web".',
                },
                url: {
                  type: Type.STRING,
                  description: 'Full https:// URL.',
                },
              },
              required: ['label', 'platform', 'url'],
            },
          },
        },
        required: ['title', 'artist', 'originalLanguage', 'matchedLyric', 'matchedPronunciation', 'matchedMeaning', 'confidenceNote', 'links'],
      },
    },
  },
  required: ['matches'],
};

const SYSTEM_INSTRUCTION = `You are a meticulous vocal coach, lyricist, and multilingual phonetics specialist helping Korean-speaking users read, pronounce, understand, and sing along to songs from YouTube and Niconico Douga.

Critical requirements:
1. Provide the COMPLETE song lyrics from start to finish (do not skip verses or truncate choruses unless genuinely instrumental).
2. Segment every line into singable breath phrases ("phrases"):
   - Whenever the singer pauses to catch a breath or has a rhythmic rest mid-line, split the line into separate phrase objects and set breathAfter: true on the phrase before the pause.
   - Set breathAfter on each line ("none", "short", "long", "stanza") faithfully reflecting how the vocalist actually breathes and rests between lines. Use "long" or "stanza" generously at real breath points so the lyric sheet has airy breathing gaps.
3. For "pronunciation":
   - If the original language is NOT Korean (e.g. English, Japanese, Spanish, French, Chinese, etc.), write accurate, natural Korean Hangul pronunciation that matches the actual sung melody and linking (연음) of each phrase (e.g., "I wanna be yours" -> "아이 워너 비 유어스", "夜に駆ける" -> "요루니 카케루").
   - If the original language IS Korean, provide natural sung liaison pronunciation with clear syllable spacing and Romanization in parentheses (e.g. "꼬치 피는 (kkochi pineun)").
4. For "korean":
   - Write natural, faithful Korean meaning aligned phrase-by-phrase so each phrase's meaning sits directly below its original text and pronunciation.
   - If the original language IS Korean, provide a subtle poetic nuance note or clean lyric line.
5. Never invent fake lyrics. Rely on the actual audio/video and verified lyrics.`;

const SONG_FINDER_SYSTEM_INSTRUCTION = `You are a multilingual music identification and phonetics expert. Users search for songs using ANY of the following input forms:
1. Original native lyrics (Japanese kanji/kana, English, Korean, Chinese, Spanish, etc.).
2. Korean Hangul phonetic approximations ("ear-heard pronunciation" / 소리나는 대로 적은 한글 발음) of non-Korean lyrics:
   - Japanese in Hangul: e.g. "유메나라바 도레호도 요캇타데쇼" -> "夢ならばどれほどよかったでしょう" (Kenshi Yonezu - Lemon), "시즈무 요우니 토케테유쿠 요우니" / "시즈무요니" -> "沈むように溶けてゆくように" (YOASOBI - 夜に駆ける), "센본자쿠라 요루니 마기레" -> "千本桜 夜ニ紛レ". Handle Korean transcription shifts such as 즈/주/쓰, 츠/쯔/츄, 후/푸, 가/카, 다/타, 바/파, 오우/오, 에이/에, particle 와/하, 오/워, missing/merged spaces.
   - English/other languages in Hangul: e.g. "이프 더 월드 워즈 엔딩" -> "If the world was ending", "레릿고" -> "Let it go", "아이 워너 비 유어스" -> "I wanna be yours". Handle Korean consonant/vowel substitutions (f/p, v/b, th/ㄷ/ㅅ, r/l, z/ㅈ, liaison/연음).
3. Japanese furigana typed in English letters (Romaji / Hepburn / Kunrei-shiki / Wāpuro rōmaji), with or without spaces:
   - e.g. "shizumu youni tokete yuku youni", "shizumuyounitoketeyukuyouni", "yumenaraba dorehodo yokatta deshou", "zankoku na tenshi no you ni", "kimi no shiranai monogatari".
   - Handle romanization variants: shi/si, chi/ti, tsu/tu, fu/hu, ji/zi/di, du/zu, sha/sya, cha/tya, ja/zya, particles ha/wa, he/e, wo/o, long vowels (ou/oo/oh/o, uu/u, ei/ee/e), n/m before b/p/m, geminate consonants (kk/tt/pp/ss/tch), and missing spaces or minor typos.
4. Korean translated meanings of foreign lyrics.

Workflow:
- Step 1: First decode the user's input (especially Hangul phonetics or English-letter Japanese furigana/romaji) into the most likely original-language lyric phrase(s) (kanji + hiragana for Japanese, exact English/native words for other languages).
- Step 2: If you have access to Google Search, search using those reconstructed original-language lyrics so you locate the real song accurately.
- Step 3: Return 1 to 3 real matching songs. Never invent fake songs or fake URLs (leave links as [] when unverified).
- Always populate matchedLyric (exact original script), matchedPronunciation (for Japanese: hiragana furigana + romaji + Korean Hangul pronunciation; for other foreign languages: Korean Hangul pronunciation), and matchedMeaning (Korean translation).`;

function buildLyricsPrompt(target: ParsedMediaTarget, info: OEmbedInfo): string {
  const platformName = target.platform === 'nicovideo' ? '니코니코 동화' : '유튜브';
  const hintTitle = info.title ? `${platformName} 영상 제목: "${info.title}"` : `${platformName} 영상 제목: 알 수 없음`;
  const hintAuthor = info.author_name ? `채널/업로더(작곡가): "${info.author_name}"` : '';
  const hintTags = info.tags && info.tags.length > 0 ? `태그: ${info.tags.join(', ')}` : '';
  const hintDesc = info.description ? `영상 설명 발췌: ${info.description}` : '';

  return `다음 ${platformName} 음악 링크의 곡을 분석해서 원어 가사, 한국어 발음 표기, 한국어 해석, 그리고 실제 가창 시 숨 쉬는 구간(호흡 간격)을 정밀하게 정리해 주세요.

- 플랫폼: ${platformName}
- URL: ${target.canonicalUrl}
- Video ID: ${target.videoId}
- ${hintTitle}
${hintAuthor ? `- ${hintAuthor}` : ''}
${hintTags ? `- ${hintTags}` : ''}
${hintDesc ? `- ${hintDesc}` : ''}

반드시 곡 전체 섹션(Verse, Pre-Chorus, Chorus, Bridge, Outro 등)을 빠짐없이 작성하고, 한 줄 안에서도 숨을 쉬거나 리듬을 끊어 부르는 지점마다 phrases를 분리해 breathAfter: true로 표시하며, 줄과 줄 사이에도 실제 숨 고르기 간격(short / long / stanza)을 정확히 구분해 주세요.`;
}

function normalizeParsedLyrics(
  raw: Record<string, unknown>,
  target: ParsedMediaTarget,
  info: OEmbedInfo,
  sources: Array<{ title: string; uri: string }>
) {
  const rawSections = Array.isArray(raw.sections)
    ? raw.sections
    : Array.isArray(raw.s)
      ? raw.s
      : [];
  const sections = rawSections
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
    .map((sec, sIdx) => {
      const rawLines = Array.isArray(sec.lines)
        ? sec.lines
        : Array.isArray(sec.l)
          ? sec.l
          : [];
      const lines = rawLines
        .filter((l): l is Record<string, unknown> => Boolean(l && typeof l === 'object'))
        .map((line, lIdx) => {
          const rawPhrases = Array.isArray(line.phrases)
            ? line.phrases
            : Array.isArray(line.p)
              ? line.p
              : [];
          const phrases = rawPhrases
            .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
            .map((p) => ({
              original: String(p.original ?? p.o ?? '').trim(),
              pronunciation: String(p.pronunciation ?? p.r ?? '').trim(),
              korean: String(p.korean ?? p.k ?? '').trim(),
              breathAfter: Boolean(p.breathAfter ?? p.b),
            }))
            .filter((p) => p.original.length > 0 || p.pronunciation.length > 0);

          const rawBreath = String(line.breathAfter ?? line.b ?? 'short').toLowerCase();
          const breathAfter = (['none', 'short', 'long', 'stanza'].includes(rawBreath)
            ? rawBreath
            : 'short') as 'none' | 'short' | 'long' | 'stanza';

          const rawTs = line.timestamp ?? line.ts;
          const rawBn = line.breathNote ?? line.bn;

          return {
            id: `s${sIdx}-l${lIdx}`,
            timestamp: rawTs ? String(rawTs).trim() : undefined,
            phrases,
            breathAfter,
            breathNote: rawBn ? String(rawBn).trim() : undefined,
          };
        })
        .filter((l) => l.phrases.length > 0);

      return {
        name: String(sec.name ?? sec.n ?? `Section ${sIdx + 1}`).trim(),
        lines,
      };
    })
    .filter((s) => s.lines.length > 0);

  const fallbackThumb =
    target.platform === 'youtube'
      ? `https://i.ytimg.com/vi/${target.videoId}/hqdefault.jpg`
      : '';

  const rawTitle = raw.title ?? raw.t;
  const rawArtist = raw.artist ?? raw.a;
  const rawLang = raw.originalLanguage ?? raw.lang;
  const rawKo = raw.isKoreanOriginal ?? raw.ko;
  const rawNote = raw.summaryNote ?? raw.note;

  return {
    id: `${target.platform}-${target.videoId}-${Date.now()}`,
    platform: target.platform,
    videoId: target.videoId,
    sourceUrl: target.canonicalUrl,
    youtubeUrl: target.canonicalUrl,
    title: String(rawTitle || info.title || '제목 미상').trim(),
    artist: String(rawArtist || info.author_name || '아티스트 미상').trim(),
    originalLanguage: String(rawLang || '다국어').trim(),
    isKoreanOriginal: Boolean(rawKo),
    thumbnailUrl: info.thumbnail_url || fallbackThumb,
    summaryNote: rawNote ? String(rawNote).trim() : undefined,
    sections,
    sources,
    analyzedAt: new Date().toISOString(),
  };
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const cleaned = text.trim();
  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced && fenced[1]) {
      try {
        return JSON.parse(fenced[1].trim()) as Record<string, unknown>;
      } catch {
        // continue
      }
    }
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function extractGroundingSources(response: {
  candidates?: Array<{
    groundingMetadata?: {
      groundingChunks?: unknown[];
    };
  }>;
}): Array<{ title: string; uri: string }> {
  const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  return rawChunks
    .map((chunk) => {
      const web = (chunk as { web?: { title?: string; uri?: string } }).web;
      const safeUri = sanitizeHttpUrl(web?.uri);
      if (!safeUri) return null;
      return {
        title: (web?.title || safeUri).trim(),
        uri: safeUri,
      };
    })
    .filter((item): item is { title: string; uri: string } => Boolean(item));
}

async function analyzeWithYouTubeVideoPart(
  target: ParsedMediaTarget,
  info: OEmbedInfo
) {
  const prompt = buildLyricsPrompt(target, info);
  const response = await generateContentWithRetry(
    {
      model: 'gemini-4-hydrogen',
      contents: [
        {
          role: 'user',
          parts: [
            {
              fileData: {
                fileUri: target.canonicalUrl,
                mimeType: 'video/*',
              },
            },
            { text: prompt },
          ],
        },
      ],
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: compactLyricsSchema,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    },
    0,
    7000,
    18000
  );

  const jsonText = response.text?.trim() ?? '';
  const parsed = extractJsonObject(jsonText);
  const sectionsArr = Array.isArray(parsed?.sections)
    ? parsed.sections
    : Array.isArray(parsed?.s)
      ? parsed.s
      : [];
  if (!parsed || sectionsArr.length === 0) {
    throw new Error('유튜브 영상에서 가사 구조를 충분히 추출하지 못했습니다.');
  }
  return { parsed, sources: [] as Array<{ title: string; uri: string }> };
}

async function analyzeWithSearchGrounding(
  target: ParsedMediaTarget,
  info: OEmbedInfo
) {
  const searchPrompt = `${buildLyricsPrompt(target, info)}

Google 검색을 사용해 이 곡의 정확한 전체 원어 가사를 확인한 뒤, 발음·한국어 해석·호흡 구절을 분석하세요.
설명 문장이나 마크다운 코드블록 밖의 텍스트 없이 반드시 아래 키를 포함한 순수 JSON 객체만 즉시 반환하세요:
{
  "t": "공식 곡 제목",
  "a": "아티스트",
  "lang": "언어 (Native)",
  "ko": false,
  "note": "호흡·발음 팁 1문장",
  "s": [
    {
      "n": "Verse 1",
      "l": [
        {
          "p": [
            { "o": "구절1", "r": "발음1", "k": "해석1", "b": true },
            { "o": "구절2", "r": "발음2", "k": "해석2", "b": false }
          ],
          "b": "long",
          "bn": "숨 고르기"
        }
      ]
    }
  ]
}`;

  let sources: Array<{ title: string; uri: string }> = [];
  let groundedText = '';

  const groundedResponse = await trySearchGroundedGenerate(searchPrompt, SYSTEM_INSTRUCTION, 10000);
  if (groundedResponse) {
    sources = extractGroundingSources(groundedResponse);
    groundedText = groundedResponse.text ?? '';
    const directJson = extractJsonObject(groundedText);
    if (directJson) {
      const validated = normalizeParsedLyrics(directJson, target, info, sources);
      if (validated.sections.length > 0) {
        return { parsed: directJson, sources, normalized: validated };
      }
    }
  }

  const hasGroundedDraft = groundedText.trim().length > 40;
  const fallbackPrompt = hasGroundedDraft
    ? `다음 곡 정보와 가사 분석 초안을 지정된 JSON 스키마로 누락 없이 정밀하게 변환하세요.\n\n영상 제목: ${info.title ?? ''}\n작곡가/채널: ${info.author_name ?? ''}\nURL: ${target.canonicalUrl}\n\n초안:\n${groundedText}`
    : buildLyricsPrompt(target, info);

  const structuredResponse = await generateContentWithRetry(
    {
      model: hasGroundedDraft ? 'gemini-3.5-flash-lite' : 'gemini-4-hydrogen',
      contents: fallbackPrompt,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: compactLyricsSchema,
        ...(hasGroundedDraft ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
      },
    },
    0,
    7000,
    20000
  );

  const structuredParsed = extractJsonObject(structuredResponse.text ?? '');
  const structuredSections = Array.isArray(structuredParsed?.sections)
    ? structuredParsed.sections
    : Array.isArray(structuredParsed?.s)
      ? structuredParsed.s
      : [];
  if (!structuredParsed || structuredSections.length === 0) {
    throw new Error('곡 정보에서 가사를 구조화하지 못했습니다.');
  }

  return { parsed: structuredParsed, sources };
}

async function resolveDirectYouTubeMatch(query: string): Promise<{ url: string; title: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2800);
  try {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    const res = await fetch(searchUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0' },
    });
    if (!res.ok) return null;
    const html = await res.text();
    const candidates: string[] = [];
    for (const m of html.matchAll(/"videoId":"([a-zA-Z0-9_-]{11})"/g)) {
      if (m[1] && !candidates.includes(m[1])) {
        candidates.push(m[1]);
        if (candidates.length >= 2) break;
      }
    }
    const oembeds = await Promise.all(
      candidates.map(async (videoId) => ({
        videoId,
        info: await fetchYouTubeOEmbed(videoId, 1800),
      }))
    );
    const valid = oembeds.find((item) => Boolean(item.info.title));
    if (valid && valid.info.title) {
      return {
        url: `https://www.youtube.com/watch?v=${valid.videoId}`,
        title: valid.info.title,
      };
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveDirectNiconicoMatch(query: string): Promise<{ url: string; title: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const apiUrl = `https://snapshot.search.nicovideo.jp/api/v2/snapshot/video/contents/search?q=${encodeURIComponent(query)}&targets=title,tags&_sort=-viewCounter&fields=contentId,title&_limit=1`;
    const res = await fetch(apiUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'SumpioLyricsStudio/1.0' },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: Array<{ contentId?: string; title?: string }>;
    };
    const top = json.data?.[0];
    if (!top?.contentId) return null;
    return {
      url: `https://www.nicovideo.jp/watch/${top.contentId}`,
      title: top.title || '니코니코 동화 영상',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function classifyLinkPlatform(url: string): 'youtube' | 'nicovideo' | 'web' {
  if (extractYouTubeVideoId(url)) return 'youtube';
  if (extractNiconicoVideoId(url)) return 'nicovideo';
  return 'web';
}

function isDirectWatchUrl(url: string): boolean {
  return Boolean(extractYouTubeVideoId(url) || extractNiconicoVideoId(url));
}

const app = express();
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.post('/api/analyze-lyrics', async (req, res) => {
  try {
    const body = req.body as { url?: string; youtubeUrl?: string };
    const rawInput = body.url || body.youtubeUrl;

    if (!rawInput || typeof rawInput !== 'string') {
      res.status(400).json({ error: '유튜브 또는 니코니코 동화 링크를 입력해 주세요.' });
      return;
    }

    const target = parseMediaTarget(rawInput);
    if (!target) {
      res.status(400).json({
        error: '올바른 유튜브(youtube.com, youtu.be) 또는 니코니코 동화(nicovideo.jp, nico.ms) 링크가 아닙니다.',
      });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: '서버에 GEMINI_API_KEY가 설정되어 있지 않습니다. Settings > Secrets 패널을 확인해 주세요.',
      });
      return;
    }

    const cacheKey = `${target.platform}:${target.videoId}`;
    const cachedLyrics = lyricsCache.get(cacheKey);
    if (cachedLyrics) {
      res.json(cachedLyrics);
      return;
    }

    let pending = inFlightLyrics.get(cacheKey);
    if (!pending) {
      pending = (async () => {
        const mediaInfo =
          target.platform === 'youtube'
            ? await fetchYouTubeOEmbed(target.videoId)
            : await fetchNiconicoThumbInfo(target.videoId);

        let analysis: {
          parsed: Record<string, unknown>;
          sources: Array<{ title: string; uri: string }>;
          normalized?: ReturnType<typeof normalizeParsedLyrics>;
        } | null = null;
        let primaryError: unknown = null;
        let finalResult: ReturnType<typeof normalizeParsedLyrics> | null = null;

        const canFastSearch = Boolean(mediaInfo.title);

        if (canFastSearch) {
          try {
            const candidate = await analyzeWithSearchGrounding(target, mediaInfo);
            const normalized =
              candidate.normalized ??
              normalizeParsedLyrics(candidate.parsed, target, mediaInfo, candidate.sources);
            const totalLines = normalized.sections.reduce((sum, s) => sum + s.lines.length, 0);
            if (normalized.sections.length > 0 && (target.platform !== 'youtube' || totalLines >= 2)) {
              analysis = candidate;
              finalResult = normalized;
            }
          } catch (err) {
            primaryError = err;
          }
        }

        if (!finalResult && !isFatalApiError(primaryError) && target.platform === 'youtube') {
          try {
            const ytAnalysis = await analyzeWithYouTubeVideoPart(target, mediaInfo);
            const normalized = normalizeParsedLyrics(
              ytAnalysis.parsed,
              target,
              mediaInfo,
              ytAnalysis.sources
            );
            if (normalized.sections.length > 0) {
              analysis = ytAnalysis;
              finalResult = normalized;
            }
          } catch (ytErr) {
            // fileData YouTube URI calls can return PERMISSION_DENIED even when text generation works
            const ytMsg = ytErr instanceof Error ? ytErr.message : String(ytErr);
            if (!ytMsg.includes('PERMISSION_DENIED') || !canFastSearch) {
              if (!primaryError) primaryError = ytErr;
            }
          }
        }

        if (!finalResult && !canFastSearch) {
          try {
            const fallbackAnalysis = await analyzeWithSearchGrounding(target, mediaInfo);
            analysis = fallbackAnalysis;
            finalResult =
              fallbackAnalysis.normalized ??
              normalizeParsedLyrics(
                fallbackAnalysis.parsed,
                target,
                mediaInfo,
                fallbackAnalysis.sources
              );
          } catch (fallbackErr) {
            return formatGeminiErrorResponse(fallbackErr || primaryError);
          }
        }

        if (!finalResult && primaryError) {
          return formatGeminiErrorResponse(primaryError);
        }

        const result =
          finalResult ??
          normalizeParsedLyrics(
            analysis?.parsed ?? {},
            target,
            mediaInfo,
            analysis?.sources ?? []
          );

        if (result.sections.length === 0) {
          return {
            errorStatus: 422,
            error: '이 영상에서는 가사 데이터를 추출할 수 없습니다. 보컬이 포함된 음악 영상인지 확인해 주세요.',
          };
        }

        lyricsCache.set(cacheKey, result);
        return result;
      })().finally(() => {
        inFlightLyrics.delete(cacheKey);
      });
      inFlightLyrics.set(cacheKey, pending);
    }

    const outcome = await pending;
    if ('errorStatus' in outcome && typeof outcome.errorStatus === 'number') {
      res.status(outcome.errorStatus).json({ error: outcome.error });
      return;
    }

    res.json(outcome);
  } catch (err) {
    const message = err instanceof Error ? err.message : '알 수 없는 서버 오류가 발생했습니다.';
    res.status(500).json({ error: message });
  }
});

app.post('/api/find-song', async (req, res) => {
  try {
    const { lyricsQuery } = req.body as { lyricsQuery?: string };
    if (!lyricsQuery || typeof lyricsQuery !== 'string' || lyricsQuery.trim().length < 2) {
      res.status(400).json({ error: '찾고 싶은 노래의 가사 구절을 입력해 주세요.' });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: '서버에 GEMINI_API_KEY가 설정되어 있지 않습니다. Settings > Secrets 패널을 확인해 주세요.',
      });
      return;
    }

    const cleanedQuery = lyricsQuery.trim().slice(0, 600);
    const finderCacheKey = `v2:${cleanedQuery.toLowerCase()}`;
    const cachedFinder = songFinderCache.get(finderCacheKey);
    if (cachedFinder) {
      res.json(cachedFinder);
      return;
    }

    let pendingFinder = inFlightFinder.get(finderCacheKey);
    if (!pendingFinder) {
      pendingFinder = (async () => {
        const searchPrompt = `사용자가 아래 노래 가사를 입력했습니다. 입력은 원어 가사, 한국어 발음(원어 가사를 소리 나는 대로 적은 한글), 일본어 후리가나의 영문 로마자 표기(예: shizumu youni, yumenaraba dorehodo 등 띄어쓰기 없이 붙어 있거나 훈령식/헵번식이 섞여 있을 수 있음), 또는 한국어 해석일 수 있습니다.

입력된 가사:
"${cleanedQuery}"

처리 순서:
1. 입력이 한글 발음이나 영문 로마자(일본어 후리가나)라면 먼저 가장 자연스러운 원어 가사(일본어라면 한자·히라가나 포함)로 복원하세요.
2. 복원한 원어 가사로 Google 검색을 수행해 실제 존재하는 정확한 곡 제목, 아티스트(또는 보컬로이드 프로듀서), 원어 가사 구절, 발음(일본어인 경우 히라가나 후리가나·로마자·한글 발음), 한국어 해석을 확인하세요.
3. 확실한 URL이 없을 때는 links를 빈 배열([])로 두고, 절대 가짜 영상 ID를 지어내지 마세요.
4. 가장 유력한 곡 1~3개를 찾아 반드시 아래 JSON 형식으로 응답하세요:
\`\`\`json
{
  "matches": [
    {
      "title": "공식 곡 제목",
      "artist": "아티스트/프로듀서",
      "originalLanguage": "일본어 (日本語)",
      "matchedLyric": "일치하는 원어 가사 구절",
      "matchedPronunciation": "히라가나 후리가나 / 영문 로마자 / 한국어 발음",
      "matchedMeaning": "한국어 해석",
      "confidenceNote": "입력한 발음/후리가나/가사가 이 곡과 어떻게 일치하는지 1문장 설명",
      "links": []
    }
  ]
}
\`\`\``;

        let sources: Array<{ title: string; uri: string }> = [];
        let rawText = '';
        let parsed: Record<string, unknown> | null = null;

        const groundedResponse = await trySearchGroundedGenerate(searchPrompt, SONG_FINDER_SYSTEM_INSTRUCTION, 15000);
        if (groundedResponse) {
          sources = extractGroundingSources(groundedResponse);
          rawText = groundedResponse.text ?? '';
          parsed = extractJsonObject(rawText);
        }

        if (!parsed || !Array.isArray(parsed.matches) || parsed.matches.length === 0) {
          const hasFinderDraft = rawText.trim().length > 30;
          const structuredPrompt = hasFinderDraft
            ? `다음 노래 검색 결과를 지정된 JSON 스키마로 정리하세요. 확실히 확인된 실제 URL만 links에 넣으세요.\n\n검색어(가사/발음/후리가나): "${cleanedQuery}"\n\n검색 초안:\n${rawText}`
            : `사용자가 입력한 가사(원어, 원어 가사의 한국어 발음 표기, 일본어 후리가나의 영문 로마자 표기, 또는 번역 의미일 수 있음)를 분석해 원어 가사로 복원한 뒤 해당하는 실제 노래 1~3곡을 정확히 찾아 JSON으로 반환하세요. 확실히 알지 못하는 URL은 지어내지 말고 links를 빈 배열([])로 두세요.\n\n입력된 가사: "${cleanedQuery}"`;

          const structuredResponse = await generateContentWithRetry(
            {
              model: hasFinderDraft ? 'gemini-3.5-flash-lite' : 'gemini-4-hydrogen',
              contents: structuredPrompt,
              config: {
                systemInstruction: SONG_FINDER_SYSTEM_INSTRUCTION,
                responseMimeType: 'application/json',
                responseSchema: songFinderSchema,
                ...(hasFinderDraft ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
              },
            },
            0,
            7000,
            18000
          );
          parsed = extractJsonObject(structuredResponse.text ?? '');
        }

        const rawMatches = Array.isArray(parsed?.matches) ? parsed.matches : [];
        const filteredMatches = rawMatches
          .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
          .slice(0, 3);

        const matches = await Promise.all(
          filteredMatches.map(async (m) => {
            const title = String(m.title ?? '').trim();
            const artist = String(m.artist ?? '').trim();
            const seenUrls = new Set<string>();
            const normalizedLinks: Array<{
              label: string;
              platform: 'youtube' | 'nicovideo' | 'web';
              url: string;
              isDirectWatch: boolean;
            }> = [];

            const titleLower = title.toLowerCase();
            const artistLower = artist.toLowerCase();

            for (const src of sources) {
              const safeSrcUrl = sanitizeHttpUrl(src.uri);
              if (!safeSrcUrl || seenUrls.has(safeSrcUrl)) continue;
              const p = classifyLinkPlatform(safeSrcUrl);
              if (p !== 'youtube' && p !== 'nicovideo') continue;

              const srcTitleLower = src.title.toLowerCase();
              const belongsToMatch =
                filteredMatches.length === 1 ||
                (titleLower.length >= 2 && srcTitleLower.includes(titleLower)) ||
                (artistLower.length >= 2 && srcTitleLower.includes(artistLower));

              if (belongsToMatch) {
                seenUrls.add(safeSrcUrl);
                normalizedLinks.push({
                  label:
                    p === 'youtube'
                      ? `YouTube · ${src.title}`
                      : `니코니코 · ${src.title}`,
                  platform: p,
                  url: safeSrcUrl,
                  isDirectWatch: isDirectWatchUrl(safeSrcUrl),
                });
              }
            }

            // Resolve verified direct YouTube and Niconico watch links on the server when not already present
            if (title) {
              const searchQuery = `${title} ${artist}`.trim();
              const needYt = !normalizedLinks.some(
                (l) => l.platform === 'youtube' && l.isDirectWatch
              );
              const needNico = !normalizedLinks.some(
                (l) => l.platform === 'nicovideo' && l.isDirectWatch
              );

              const [ytResolved, nicoResolvedInitial] = await Promise.all([
                needYt ? resolveDirectYouTubeMatch(searchQuery) : Promise.resolve(null),
                needNico ? resolveDirectNiconicoMatch(searchQuery) : Promise.resolve(null),
              ]);

              const nicoResolved =
                nicoResolvedInitial ||
                (needNico && artist && title.length >= 2
                  ? await resolveDirectNiconicoMatch(title)
                  : null);

              if (ytResolved && !seenUrls.has(ytResolved.url)) {
                seenUrls.add(ytResolved.url);
                normalizedLinks.unshift({
                  label: ytResolved.title,
                  platform: 'youtube',
                  url: ytResolved.url,
                  isDirectWatch: true,
                });
              }

              if (nicoResolved && !seenUrls.has(nicoResolved.url)) {
                seenUrls.add(nicoResolved.url);
                normalizedLinks.push({
                  label: nicoResolved.title,
                  platform: 'nicovideo',
                  url: nicoResolved.url,
                  isDirectWatch: true,
                });
              }

              const encodedQuery = encodeURIComponent(searchQuery);
              if (!normalizedLinks.some((l) => l.platform === 'youtube')) {
                normalizedLinks.push({
                  label: 'YouTube에서 이 곡 검색',
                  platform: 'youtube',
                  url: `https://www.youtube.com/results?search_query=${encodedQuery}`,
                  isDirectWatch: false,
                });
              }
              if (!normalizedLinks.some((l) => l.platform === 'nicovideo')) {
                normalizedLinks.push({
                  label: '니코니코 동화에서 검색',
                  platform: 'nicovideo',
                  url: `https://www.nicovideo.jp/search/${encodedQuery}`,
                  isDirectWatch: false,
                });
              }
            }

            return {
              title: title || '제목 미상',
              artist: artist || '아티스트 미상',
              originalLanguage: String(m.originalLanguage ?? '다국어').trim(),
              matchedLyric: String(m.matchedLyric ?? '').trim(),
              matchedPronunciation: String(m.matchedPronunciation ?? '').trim() || undefined,
              matchedMeaning: String(m.matchedMeaning ?? '').trim(),
              confidenceNote: String(m.confidenceNote ?? '').trim(),
              links: normalizedLinks,
            };
          })
        );

        const validMatches = matches.filter(
          (m) => m.title !== '제목 미상' || m.matchedLyric.length > 0
        );

        if (validMatches.length === 0) {
          return {
            errorStatus: 404,
            error: '입력하신 가사와 일치하는 곡을 찾지 못했습니다. 다른 구절이나 원어 철자를 함께 입력해 보세요.',
          };
        }

        const finderPayload = {
          query: cleanedQuery,
          matches: validMatches,
          sources,
          searchedAt: new Date().toISOString(),
        };
        songFinderCache.set(finderCacheKey, finderPayload);
        return finderPayload;
      })().finally(() => {
        inFlightFinder.delete(finderCacheKey);
      });
      inFlightFinder.set(finderCacheKey, pendingFinder);
    }

    const finderOutcome = await pendingFinder;
    if ('errorStatus' in finderOutcome && typeof finderOutcome.errorStatus === 'number') {
      res.status(finderOutcome.errorStatus).json({ error: finderOutcome.error });
      return;
    }

    res.json(finderOutcome);
  } catch (err) {
    const formatted = formatGeminiErrorResponse(err, '노래를 찾지 못했습니다');
    res.status(formatted.errorStatus).json({ error: formatted.error });
  }
});

app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
    res.status(400).json({ error: '잘못된 JSON 요청 형식입니다.' });
    return;
  }
  next(err);
});

async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: '요청한 API 경로를 찾을 수 없습니다.' });
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
