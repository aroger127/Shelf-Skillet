import 'dotenv/config';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

// Read public Firebase project ID for verifying Firebase ID tokens
const firebaseConfigPath = path.join(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(
  fs.readFileSync(firebaseConfigPath, 'utf-8')
) as { projectId: string };

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// --- Firebase ID Token Verification (RS256 via Google public x509 certs) ---
interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}
let certCache: CertCache | null = null;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (certCache && Date.now() < certCache.expiresAt) {
    return certCache.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
    { signal: AbortSignal.timeout(8000) }
  );
  if (!resp.ok) {
    throw new Error('Failed to fetch Firebase auth certificates');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  const certs = (await resp.json()) as Record<string, string>;
  certCache = {
    certs,
    expiresAt: Date.now() + maxAgeSec * 1000,
  };
  return certs;
}

function decodeBase64Url(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

async function verifyFirebaseIdToken(token: string): Promise<{ uid: string }> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed token');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(decodeBase64Url(headerB64).toString('utf-8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf-8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email_verified?: boolean;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Invalid token algorithm');
  }
  const certs = await getFirebasePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Unknown signing key');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signature = decodeBase64Url(sigB64);
  const validSig = verifier.verify(certPem, signature);
  if (!validSig) {
    throw new Error('Invalid token signature');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${firebaseConfig.projectId}`;
  if (
    payload.aud !== firebaseConfig.projectId ||
    payload.iss !== expectedIssuer ||
    !payload.sub ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec ||
    typeof payload.iat !== 'number' ||
    payload.iat > nowSec + 300
  ) {
    throw new Error('Token claims invalid or expired');
  }

  return { uid: payload.sub };
}

async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sign in required to extract recipes.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Sign in required to extract recipes.' });
    return;
  }
  try {
    await verifyFirebaseIdToken(token);
    next();
  } catch {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }
}

// --- SSRF Protection for User-Provided Recipe URLs ---
function isBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const octets = ip.split('.').map(Number);
    if (octets.length !== 4 || octets.some((n) => Number.isNaN(n))) return true;
    const [a, b] = octets;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // link-local / metadata 169.254.0.0/16
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a >= 224) return true; // multicast/reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    const norm = ip.toLowerCase();
    if (norm === '::' || norm === '::1') return true;
    if (norm.startsWith('fc') || norm.startsWith('fd')) return true; // unique local fc00::/7
    if (norm.startsWith('fe80:')) return true; // link-local fe80::/10
    if (norm.startsWith('::ffff:')) {
      const mappedV4 = norm.slice('::ffff:'.length);
      return isBlockedIp(mappedV4);
    }
    return false;
  }

  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Please enter a valid web URL starting with https:// or http://.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// recipe URLs are supported.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Private or local network URLs cannot be fetched.');
  }

  if (net.isIP(hostname)) {
    if (isBlockedIp(hostname)) {
      throw new Error('Private or reserved IP addresses cannot be fetched.');
    }
    return parsed;
  }

  const records = await dns.lookup(hostname, { all: true });
  if (records.length === 0) {
    throw new Error('Could not resolve that website address.');
  }
  for (const rec of records) {
    if (isBlockedIp(rec.address)) {
      throw new Error('That address resolves to a restricted network range.');
    }
  }
  return parsed;
}

async function fetchPublicRecipeHtml(rawUrl: string): Promise<string> {
  let currentUrl = await assertSafePublicUrl(rawUrl);

  for (let hop = 0; hop <= 3; hop++) {
    const resp = await fetch(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
      headers: {
        'User-Agent':
          'Mozilla/5.0 (compatible; ShelfAndSkilletRecipeReader/1.0)',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
      },
    });

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location) {
        throw new Error('Redirect response missing location.');
      }
      const nextUrl = new URL(location, currentUrl);
      currentUrl = await assertSafePublicUrl(nextUrl.toString());
      continue;
    }

    if (!resp.ok) {
      throw new Error(`HTTP_${resp.status}`);
    }

    const reader = resp.body?.getReader();
    if (!reader) {
      return await resp.text();
    }

    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    const maxBytes = 2 * 1024 * 1024;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
    }
    return Buffer.concat(chunks).toString('utf-8');
  }

  throw new Error('Too many redirects while loading recipe URL.');
}

function extractReadableTextFromHtml(html: string): string {
  const jsonLdBlocks: string[] = [];
  const ldRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = ldRegex.exec(html)) !== null) {
    if (match[1] && match[1].includes('Recipe')) {
      jsonLdBlocks.push(match[1].trim().slice(0, 12000));
    }
  }

  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 18000);

  if (jsonLdBlocks.length > 0) {
    return `Structured Recipe Data:\n${jsonLdBlocks.join('\n')}\n\nPage Text:\n${stripped}`;
  }
  return stripped;
}

// --- Gemini Recipe Schema & Normalizer ---
const RECIPE_EXTRACTION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING, description: 'Recipe title, concise and clear.' },
    kind: {
      type: Type.STRING,
      description: 'Use "recipe".',
    },
    seasons: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        '0 to 4 values from: spring, summer, fall, winter indicating which seasons fit best (empty array if year-round).',
    },
    mealTypes: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '1 to 4 values from: breakfast, lunch, dinner, snack.',
    },
    cuisine: { type: Type.STRING, description: 'Cuisine or style, e.g. Italian, Mexican, Everyday.' },
    prepMinutes: { type: Type.INTEGER, description: 'Preparation time in minutes.' },
    cookMinutes: { type: Type.INTEGER, description: 'Cooking time in minutes.' },
    servings: { type: Type.INTEGER, description: 'Number of servings (1 to 24).' },
    proteinType: {
      type: Type.STRING,
      description: 'Primary protein/diet category: one of chicken, fish, beef, pork, eggs, vegetarian, vegan, other.',
    },
    effort: {
      type: Type.STRING,
      description: 'One of: quick, moderate, project.',
    },
    tags: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Up to 6 short lowercase tags like one-pan, high-protein, vegetarian.',
    },
    ingredients: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING, description: 'Clean ingredient name without quantities or prep verbs.' },
          quantity: { type: Type.NUMBER, description: 'Numeric quantity (use 1 if unspecified or to taste).' },
          unit: { type: Type.STRING, description: 'Unit such as pcs, cups, tbsp, tsp, oz, lb, g, cans, cloves.' },
          optional: { type: Type.BOOLEAN, description: 'True if garnish or optional.' },
        },
        required: ['name', 'quantity', 'unit', 'optional'],
      },
    },
    steps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Clear step-by-step cooking instructions.',
    },
    notes: {
      type: Type.STRING,
      description: 'Any helpful storage, substitution, or author notes.',
    },
  },
  required: [
    'title',
    'kind',
    'mealTypes',
    'cuisine',
    'prepMinutes',
    'cookMinutes',
    'servings',
    'proteinType',
    'effort',
    'tags',
    'ingredients',
    'steps',
    'notes',
  ],
};

const SYSTEM_INSTRUCTION = `You are a culinary data extractor. Extract a single structured recipe from the provided text, webpage content, or PDF document.
Normalize ingredient names cleanly so they match pantry inventory items (e.g., use "Garlic" instead of "3 cloves garlic, minced", and put 3 in quantity and "cloves" in unit). Convert fractions like 1/2 to 0.5.
For proteinType choose strictly from: chicken, fish, beef, pork, eggs, vegetarian, vegan, other.
For mealTypes choose strictly from: breakfast, lunch, dinner, snack.
For seasons choose any matching values from: spring, summer, fall, winter (e.g., ["fall", "winter"] for chili/soups/stews, ["spring", "summer"] for grilled dishes/salads, or [] for year-round).
For effort choose strictly from: quick (total <= 25 min), moderate (26-55 min), project (> 55 min).
If the source clearly does not contain a recipe, return a title starting with "NO_RECIPE_FOUND".`;

function normalizeExtractedRecipe(raw: Record<string, unknown>) {
  const title = String(raw.title || '').trim().slice(0, 120);
  if (!title || title.startsWith('NO_RECIPE_FOUND')) {
    throw new Error('Could not find a readable recipe in that source.');
  }

  const allowedMealTypes = new Set(['breakfast', 'lunch', 'dinner', 'snack']);
  const rawMeals = Array.isArray(raw.mealTypes) ? raw.mealTypes : [];
  const mealTypes = rawMeals
    .map((m) => String(m).toLowerCase().trim())
    .filter((m) => allowedMealTypes.has(m))
    .slice(0, 4);

  const allowedProteins = new Set([
    'chicken',
    'fish',
    'beef',
    'pork',
    'eggs',
    'vegetarian',
    'vegan',
    'other',
  ]);
  const rawProtein = String(raw.proteinType || 'other').toLowerCase().trim();
  const proteinType = allowedProteins.has(rawProtein) ? rawProtein : 'other';

  const rawEffort = String(raw.effort || 'moderate').toLowerCase().trim();
  const effort =
    rawEffort === 'quick' || rawEffort === 'project' ? rawEffort : 'moderate';

  const rawIngredients = Array.isArray(raw.ingredients) ? raw.ingredients : [];
  const ingredients = rawIngredients
    .slice(0, 40)
    .map((item) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Record<
        string,
        unknown
      >;
      return {
        name: String(obj.name || '').trim().slice(0, 100),
        quantity: Math.max(0, Math.min(10000, Number(obj.quantity) || 1)),
        unit: (String(obj.unit || 'pcs').trim() || 'pcs').slice(0, 30),
        optional: Boolean(obj.optional),
      };
    })
    .filter((i) => i.name.length > 0);

  const rawSteps = Array.isArray(raw.steps) ? raw.steps : [];
  const steps = rawSteps
    .slice(0, 30)
    .map((s) => String(s || '').trim().slice(0, 600))
    .filter((s) => s.length > 0);

  const rawTags = Array.isArray(raw.tags) ? raw.tags : [];
  const tags = rawTags
    .slice(0, 10)
    .map((t) => String(t || '').trim().slice(0, 40))
    .filter((t) => t.length > 0);

  const allowedSeasons = new Set(['spring', 'summer', 'fall', 'winter']);
  const rawSeasons = Array.isArray(raw.seasons) ? raw.seasons : [];
  const seasons: string[] = [];
  for (const s of rawSeasons) {
    const val = String(s || '').toLowerCase().trim();
    if (allowedSeasons.has(val) && !seasons.includes(val)) {
      seasons.push(val);
    }
    if (seasons.length >= 4) break;
  }

  return {
    title,
    kind: 'recipe' as const,
    seasons,
    mealTypes: mealTypes.length > 0 ? mealTypes : ['dinner'],
    cuisine: (String(raw.cuisine || 'Everyday').trim() || 'Everyday').slice(0, 40),
    prepMinutes: Math.max(0, Math.min(1440, Math.round(Number(raw.prepMinutes) || 10))),
    cookMinutes: Math.max(0, Math.min(1440, Math.round(Number(raw.cookMinutes) || 15))),
    servings: Math.max(1, Math.min(24, Math.round(Number(raw.servings) || 2))),
    proteinType,
    effort,
    tags,
    ingredients:
      ingredients.length > 0
        ? ingredients
        : [{ name: 'Main ingredient', quantity: 1, unit: 'pcs', optional: false }],
    steps,
    notes: String(raw.notes || '').trim().slice(0, 1000),
  };
}

function parseJsonResponse(text: string | undefined): Record<string, unknown> {
  if (!text) throw new Error('Model returned an empty response.');
  const cleaned = text
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  return JSON.parse(cleaned) as Record<string, unknown>;
}

const PRIMARY_RECIPE_MODEL = 'gemini-4-hydrogen';
const FALLBACK_RECIPE_MODEL = 'gemini-3.1-flash-lite';

function parseUpstreamError(err: unknown): {
  statusCode?: number;
  apiStatus?: string;
  message: string;
} {
  const rawMessage =
    err instanceof Error ? err.message : typeof err === 'string' ? err : 'Unknown error';
  const statusFromProp =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : NaN;

  let parsedCode = Number.isFinite(statusFromProp) ? statusFromProp : undefined;
  let parsedApiStatus: string | undefined;
  let cleanMessage = rawMessage;

  const jsonStart = rawMessage.indexOf('{');
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(rawMessage.slice(jsonStart)) as {
        error?: { code?: number; status?: string; message?: string };
      };
      if (parsed?.error) {
        if (typeof parsed.error.code === 'number') {
          parsedCode = parsed.error.code;
        }
        if (typeof parsed.error.status === 'string') {
          parsedApiStatus = parsed.error.status;
        }
        if (typeof parsed.error.message === 'string' && parsed.error.message.trim()) {
          cleanMessage = parsed.error.message.trim();
        }
      }
    } catch {
      // Keep raw message if not JSON
    }
  }

  return {
    statusCode: parsedCode,
    apiStatus: parsedApiStatus,
    message: cleanMessage,
  };
}

function isTransientModelError(err: unknown): boolean {
  const { statusCode, apiStatus, message } = parseUpstreamError(err);
  if (statusCode === 503 || statusCode === 502 || statusCode === 504 || statusCode === 500) {
    return true;
  }
  if (apiStatus === 'UNAVAILABLE' || apiStatus === 'INTERNAL') {
    return true;
  }
  const lower = message.toLowerCase();
  return (
    lower.includes('high demand') ||
    lower.includes('temporarily unavailable') ||
    lower.includes('overloaded') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateRecipeWithRetry(params: {
  contents: unknown;
  config: Record<string, unknown>;
  allowFallbackModel?: boolean;
}) {
  const modelsToTry = params.allowFallbackModel
    ? [PRIMARY_RECIPE_MODEL, FALLBACK_RECIPE_MODEL]
    : [PRIMARY_RECIPE_MODEL];

  let lastError: unknown;

  for (let mIdx = 0; mIdx < modelsToTry.length; mIdx++) {
    const model = modelsToTry[mIdx];
    const maxAttempts = 2;
    const modelConfig =
      model === PRIMARY_RECIPE_MODEL
        ? {
            ...params.config,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          }
        : params.config;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await ai.models.generateContent({
          model,
          contents: params.contents as Parameters<typeof ai.models.generateContent>[0]['contents'],
          config: modelConfig as Parameters<typeof ai.models.generateContent>[0]['config'],
        });
      } catch (err) {
        lastError = err;
        const parsed = parseUpstreamError(err);
        console.warn(
          `[parse-recipe] ${model} attempt ${attempt}/${maxAttempts} failed (${parsed.statusCode ?? 'unknown'} ${parsed.apiStatus ?? ''})`
        );
        if (!isTransientModelError(err)) {
          throw err;
        }
        if (attempt < maxAttempts || mIdx < modelsToTry.length - 1) {
          const delayMs = 1200 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 300);
          await sleep(delayMs);
        }
      }
    }
  }

  throw lastError;
}

// --- Express App ---
const app = express();
app.use(express.json({ limit: '15mb' }));

app.post('/api/parse-recipe', requireAuth, async (req: Request, res: Response) => {
  if (!process.env.GEMINI_API_KEY) {
    res.status(500).json({
      error:
        'GEMINI_API_KEY is not configured. Please check the key in Settings > Secrets.',
    });
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    mode?: unknown;
    text?: unknown;
    url?: unknown;
    fileBase64?: unknown;
    mimeType?: unknown;
  };

  const mode = body.mode;
  if (mode !== 'text' && mode !== 'url' && mode !== 'pdf') {
    res.status(400).json({ error: 'Invalid import mode. Expected text, url, or pdf.' });
    return;
  }

  try {
    let rawParsed: Record<string, unknown>;

    if (mode === 'text') {
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!text) {
        res.status(400).json({ error: 'Please paste some recipe text to extract.' });
        return;
      }
      if (text.length > 50000) {
        res.status(400).json({ error: 'Pasted text is too long (50,000 char limit).' });
        return;
      }

      const response = await generateRecipeWithRetry({
        contents: `Extract the recipe from the following text:\n\n${text}`,
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: RECIPE_EXTRACTION_SCHEMA,
        },
        allowFallbackModel: true,
      });
      rawParsed = parseJsonResponse(response.text);
    } else if (mode === 'pdf') {
      const fileBase64 = typeof body.fileBase64 === 'string' ? body.fileBase64.trim() : '';
      const mimeType = typeof body.mimeType === 'string' ? body.mimeType : '';
      if (!fileBase64 || mimeType !== 'application/pdf') {
        res.status(400).json({ error: 'Please upload a valid .pdf file.' });
        return;
      }
      if (fileBase64.length > 14_000_000) {
        res.status(400).json({ error: 'PDF file exceeds the 10 MB size limit.' });
        return;
      }

      const response = await generateRecipeWithRetry({
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: 'application/pdf',
                data: fileBase64,
              },
            },
            {
              text: 'Read this PDF recipe document and extract its complete structured recipe fields.',
            },
          ],
        },
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: RECIPE_EXTRACTION_SCHEMA,
        },
        allowFallbackModel: true,
      });
      rawParsed = parseJsonResponse(response.text);
    } else {
      // mode === 'url'
      const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
      if (!rawUrl) {
        res.status(400).json({ error: 'Please enter a recipe webpage URL.' });
        return;
      }

      // First validate public URL against SSRF rules
      const safeUrl = await assertSafePublicUrl(rawUrl);
      let fetchedText: string | null = null;

      try {
        const html = await fetchPublicRecipeHtml(safeUrl.toString());
        fetchedText = extractReadableTextFromHtml(html);
      } catch (fetchErr) {
        const msg = fetchErr instanceof Error ? fetchErr.message : '';
        // If a site blocks automated HTTP fetch (403/429/401), try Gemini URL Context as fallback
        if (!msg.startsWith('HTTP_')) {
          throw fetchErr;
        }
      }

      if (fetchedText && fetchedText.length > 100) {
        const response = await generateRecipeWithRetry({
          contents: `Extract the recipe from this webpage (${safeUrl.toString()}):\n\n${fetchedText}`,
          config: {
            systemInstruction: SYSTEM_INSTRUCTION,
            responseMimeType: 'application/json',
            responseSchema: RECIPE_EXTRACTION_SCHEMA,
          },
          allowFallbackModel: true,
        });
        rawParsed = parseJsonResponse(response.text);
      } else {
        // Fallback using Gemini URL Context tool
        const response = await generateRecipeWithRetry({
          contents: `Read the recipe at ${safeUrl.toString()} and return ONLY valid JSON with keys: title, seasons (array from spring/summer/fall/winter or empty), mealTypes (array from breakfast/lunch/dinner/snack), cuisine, prepMinutes, cookMinutes, servings, proteinType (chicken/fish/beef/pork/eggs/vegetarian/vegan/other), effort (quick/moderate/project), tags (array), ingredients (array of {name, quantity, unit, optional}), steps (array of strings), notes.`,
          config: {
            systemInstruction: SYSTEM_INSTRUCTION,
            tools: [{ urlContext: {} }],
          },
          allowFallbackModel: false,
        });
        rawParsed = parseJsonResponse(response.text);
      }
    }

    const recipe = normalizeExtractedRecipe(rawParsed);
    res.json({ recipe });
  } catch (err) {
    const parsed = parseUpstreamError(err);
    if (isTransientModelError(err)) {
      res.status(503).json({
        error:
          'Google’s recipe extraction AI is experiencing a temporary spike in traffic (503 Unavailable). We retried automatically, but demand is still high—please try importing again in a few moments.',
      });
      return;
    }
    if (parsed.statusCode === 429 || parsed.apiStatus === 'RESOURCE_EXHAUSTED') {
      res.status(429).json({
        error:
          'Recipe extraction rate limit reached. Please wait a minute before importing another file.',
      });
      return;
    }
    if (
      parsed.statusCode === 403 ||
      parsed.apiStatus === 'PERMISSION_DENIED' ||
      parsed.message.includes('API_KEY')
    ) {
      res.status(502).json({
        error:
          'Gemini API key permission error. Please check your GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }
    res.status(422).json({
      error: parsed.message || 'Unable to extract recipe from that source.',
    });
  }
});

async function startServer() {
  if (isProduction) {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
