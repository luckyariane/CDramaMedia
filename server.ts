import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const WEIBO_FETCH_TIMEOUT_MS = 8000;
const VISITOR_COOKIE_TTL_MS = 30 * 60 * 1000;

const ALLOWED_WEIBO_HOSTS = new Set([
  'weibo.com',
  'www.weibo.com',
  'm.weibo.cn',
  'weibo.cn',
]);

const SINAIMG_HOST_REGEX = /^(?:wx|ww|tva|tvax|ws|wwc|n|p)[0-9]*\.sinaimg\.cn$/i;
const NUMERIC_UID_REGEX = /^[0-9]{5,20}$/;
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Live-verified popular actor & official studio Weibo accounts (UIDs verified via weibo.com/ajax/side/search)
interface CuratedActor {
  name: string;
  chineseName: string;
  weiboUid: string;
  category: string;
  keywords: string[];
  description: string;
  recentNote: string;
}

const VERIFIED_ACTORS: CuratedActor[] = [
  {
    name: 'Dilraba Dilmurat',
    chineseName: 'Dear-迪丽热巴',
    weiboUid: '1669879400',
    category: 'C-Drama Leads',
    keywords: ['dilraba', 'dilmurat', 'reba', '迪丽热巴', 'c-drama', 'fashion', 'editorial'],
    description: 'Leading actress known for major costume and modern dramas and luxury fashion campaigns.',
    recentNote: 'Posts editorial portraits, magazine shoots, and red-carpet photo sets.',
  },
  {
    name: 'Xiao Zhan',
    chineseName: '肖战',
    weiboUid: '1792951112',
    category: 'C-Drama Leads',
    keywords: ['xiao zhan', 'xz', '肖战', 'sean xiao', 'c-drama', 'film', 'music'],
    description: 'Actor and singer known for hit television dramas, stage productions, and film roles.',
    recentNote: 'Shares curated daily photos, travel frames, and campaign previews.',
  },
  {
    name: 'Wang Yibo',
    chineseName: '王一博·YIBO',
    weiboUid: '5492443184',
    category: 'Film Actors',
    keywords: ['wang yibo', 'yibo', '王一博', 'film', 'music', 'stage', 'editorial'],
    description: 'Film actor, dancer, and vocalist starring in acclaimed theatrical releases.',
    recentNote: 'Updates with film promotions, fashion week photography, and motorsport shots.',
  },
  {
    name: 'Bai Lu',
    chineseName: '白鹿',
    weiboUid: '2616380702',
    category: 'C-Drama Leads',
    keywords: ['bai lu', 'bailu', '白鹿', 'c-drama', 'editorial'],
    description: 'Popular drama lead recognized for historical romances and variety appearances.',
    recentNote: 'Frequent behind-the-scenes portraits and casual photo dumps.',
  },
  {
    name: 'Zhao Lusi Studio',
    chineseName: '赵露思工作室官微',
    weiboUid: '7327934610',
    category: 'Official Studios',
    keywords: ['zhao lusi', 'rosy zhao', 'lusi', '赵露思', 'studio', 'c-drama'],
    description: 'Official studio feed for actress Zhao Lusi covering drama and event appearances.',
    recentNote: 'High-resolution event galleries and magazine lookbooks.',
  },
  {
    name: 'Yang Zi',
    chineseName: '杨紫',
    weiboUid: '1227368500',
    category: 'C-Drama Leads',
    keywords: ['yang zi', 'yangzi', 'andy yang', '杨紫', 'c-drama', 'film'],
    description: 'Versatile drama and film actress with numerous top-rated series.',
    recentNote: 'Drama set stills, festival looks, and personal updates.',
  },
  {
    name: 'Dylan Wang',
    chineseName: '王鹤棣_Dylan',
    weiboUid: '2731728324',
    category: 'C-Drama Leads',
    keywords: ['dylan wang', 'wang hedi', 'hedi', '王鹤棣', 'c-drama', 'fashion'],
    description: 'Actor known for breakout fantasy dramas and streetwear collaborations.',
    recentNote: 'Event photography, brand editorials, and travel snapshots.',
  },
  {
    name: 'Esther Yu',
    chineseName: '虞书欣',
    weiboUid: '5620452341',
    category: 'C-Drama Leads',
    keywords: ['esther yu', 'yu shuxin', '虞书欣', 'c-drama', 'fashion', 'music'],
    description: 'Actress and singer celebrated for vibrant fashion style and popular series.',
    recentNote: 'Regular high-frequency photo diaries and editorial sets.',
  },
  {
    name: 'Zhang Linghe',
    chineseName: '张凌赫z',
    weiboUid: '7051114584',
    category: 'Editorial & Fashion',
    keywords: ['zhang linghe', 'linghe', '张凌赫', 'c-drama', 'fashion', 'editorial'],
    description: 'Rising leading actor featured in major historical dramas and menswear editorials.',
    recentNote: 'Studio lookbooks, fashion week stills, and set photography.',
  },
  {
    name: 'Liu Yifei',
    chineseName: '刘亦菲',
    weiboUid: '3261134763',
    category: 'Film Actors',
    keywords: ['liu yifei', 'crystal liu', '刘亦菲', 'film', 'editorial', 'fashion'],
    description: 'Internationally recognized film and drama actress and luxury house ambassador.',
    recentNote: 'Candid portraits, travel photography, and luxury campaign imagery.',
  },
  {
    name: 'Yang Mi',
    chineseName: '杨幂',
    weiboUid: '1195242865',
    category: 'Editorial & Fashion',
    keywords: ['yang mi', 'yangmi', '杨幂', 'film', 'fashion', 'editorial'],
    description: 'Veteran screen star known for leading dramas, films, and major magazine covers.',
    recentNote: 'Cover shoots, gala appearances, and everyday snapshots.',
  },
  {
    name: 'Zhao Liying',
    chineseName: '赵丽颖',
    weiboUid: '1259110474',
    category: 'Film Actors',
    keywords: ['zhao liying', 'zanilia', '赵丽颖', 'film', 'c-drama'],
    description: 'Award-winning film and television actress celebrated for dramatic lead roles.',
    recentNote: 'Film stills, award ceremony photos, and studio portraits.',
  },
  {
    name: 'Cheng Yi',
    chineseName: '成毅',
    weiboUid: '2060419113',
    category: 'C-Drama Leads',
    keywords: ['cheng yi', '成毅', 'c-drama', 'wuxia'],
    description: 'Popular actor known for acclaimed wuxia and historical adventure dramas.',
    recentNote: 'Drama promotion photos and festive portrait posts.',
  },
  {
    name: 'Hu Ge',
    chineseName: '胡歌',
    weiboUid: '1223178222',
    category: 'Film Actors',
    keywords: ['hu ge', 'huge', '胡歌', 'film', 'editorial'],
    description: 'Acclaimed film and television actor noted for landmark prestige dramas.',
    recentNote: 'Documentary frames, magazine shoots, and festival portraits.',
  },
  {
    name: 'Bai Lu Studio',
    chineseName: '白鹿官方工作室',
    weiboUid: '7555511345',
    category: 'Official Studios',
    keywords: ['bai lu studio', '白鹿工作室', '白鹿官方工作室', 'studio', 'editorial'],
    description: 'Official studio account for Bai Lu sharing full-resolution event galleries.',
    recentNote: 'Dedicated multi-photo sets for every red carpet and shoot.',
  },
  {
    name: 'Dilraba Studio',
    chineseName: '嘉行迪丽热巴工作室',
    weiboUid: '6269329742',
    category: 'Official Studios',
    keywords: ['dilraba studio', '嘉行迪丽热巴工作室', '迪丽热巴工作室', 'studio', 'fashion'],
    description: 'Official studio feed for Dilraba Dilmurat publishing HD photoshoot sets.',
    recentNote: 'High-resolution fashion, cover, and backstage albums.',
  },
  {
    name: 'Xiao Zhan Studio',
    chineseName: '肖战工作室',
    weiboUid: '6643123988',
    category: 'Official Studios',
    keywords: ['xiao zhan studio', '肖战工作室', 'studio', 'editorial', 'music'],
    description: 'Official studio account for Xiao Zhan covering concerts, events, and film.',
    recentNote: 'Curated editorial galleries and event photo recaps.',
  },
  {
    name: 'Hou Minghao',
    chineseName: '侯明昊',
    weiboUid: '1831550987',
    category: 'C-Drama Leads',
    keywords: ['hou minghao', 'neo hou', '侯明昊', 'c-drama', 'music'],
    description: 'Actor and singer known for fantasy, mystery, and youth dramas.',
    recentNote: 'Shares drama stills, variety looks, and personal photography.',
  },
  {
    name: 'Hou Minghao Studio',
    chineseName: '侯明昊工作室',
    weiboUid: '5763552342',
    category: 'Official Studios',
    keywords: ['hou minghao studio', 'neo hou studio', '侯明昊工作室', 'studio'],
    description: 'Official studio feed for Hou Minghao featuring event and editorial shoots.',
    recentNote: 'High-resolution behind-the-scenes portraits and press event sets.',
  },
];

let cachedVisitorCookie: { cookie: string; expiresAt: number } | null = null;

function isSafeExternalUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

function isSafeWeiboUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (parsed.username || parsed.password) return false;
    if (isPrivateOrLocalHostname(parsed.hostname)) return false;
    return ALLOWED_WEIBO_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function isSafeSinaImgUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '80' && parsed.port !== '443') return null;
    if (isPrivateOrLocalHostname(parsed.hostname)) return null;
    if (!SINAIMG_HOST_REGEX.test(parsed.hostname)) return null;
    parsed.protocol = 'https:';
    return parsed;
  } catch {
    return null;
  }
}

function sanitizeFilename(input: string): string {
  const cleaned = input
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 96);
  if (!cleaned) return 'weibo_photo.jpg';
  if (!/\.(jpg|jpeg|png|webp|gif)$/i.test(cleaned)) {
    return `${cleaned}.jpg`;
  }
  return cleaned;
}

function sanitizeId(input: string, fallback: string): string {
  const cleaned = input.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64);
  return cleaned && SAFE_ID_REGEX.test(cleaned) ? cleaned : fallback;
}

function stripHtml(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function formatWeiboDate(raw: string | undefined, fallbackYear?: string, fallbackMonth?: string): string {
  if (raw) {
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    }
    return raw.slice(0, 80);
  }
  if (fallbackYear && fallbackMonth) {
    const monthIdx = Number(fallbackMonth) - 1;
    const d = new Date(Number(fallbackYear), monthIdx, 1);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
    }
    return `${fallbackYear}-${fallbackMonth}`;
  }
  return 'Recent';
}

function formatFollowers(val: unknown): string {
  if (typeof val === 'string' && val.trim()) return val.trim().slice(0, 40);
  if (typeof val === 'number' && Number.isFinite(val)) {
    if (val >= 1000000) return `${(val / 1000000).toFixed(1)}M`;
    if (val >= 1000) return `${(val / 1000).toFixed(1)}K`;
    return String(val);
  }
  return '';
}

function parseWeiboInput(rawInput: string): {
  uid?: string;
  screenName?: string;
  query: string;
  originalUrl?: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) return { query: '' };

  if (NUMERIC_UID_REGEX.test(trimmed)) {
    return {
      uid: trimmed,
      query: trimmed,
      originalUrl: `https://weibo.com/u/${trimmed}`,
    };
  }

  let candidateUrl = trimmed;
  if (/^(?:www\.)?(?:m\.)?weibo\.(?:com|cn)\//i.test(candidateUrl)) {
    candidateUrl = `https://${candidateUrl}`;
  }

  if (isSafeWeiboUrl(candidateUrl)) {
    const parsed = new URL(candidateUrl);
    const segments = parsed.pathname.split('/').filter(Boolean);

    if ((segments[0] === 'u' || segments[0] === 'profile') && segments[1] && NUMERIC_UID_REGEX.test(segments[1])) {
      return {
        uid: segments[1],
        query: segments[1],
        originalUrl: `https://weibo.com/u/${segments[1]}`,
      };
    }

    if (segments[0] === 'p' && segments[1]) {
      const uidMatch = segments[1].match(/^100[0-9]{3}([0-9]{5,20})$/);
      if (uidMatch) {
        return {
          uid: uidMatch[1],
          query: uidMatch[1],
          originalUrl: `https://weibo.com/u/${uidMatch[1]}`,
        };
      }
    }

    if (segments[0] && NUMERIC_UID_REGEX.test(segments[0])) {
      return {
        uid: segments[0],
        query: segments[0],
        originalUrl: `https://weibo.com/u/${segments[0]}`,
      };
    }

    if (segments[0] === 'n' && segments[1]) {
      return {
        screenName: decodeURIComponent(segments[1]),
        query: decodeURIComponent(segments[1]),
        originalUrl: candidateUrl,
      };
    }

    if (segments[0] && !['home', 'login', 'signup', 'feed', 'hot'].includes(segments[0].toLowerCase())) {
      return {
        screenName: decodeURIComponent(segments[0]),
        query: decodeURIComponent(segments[0]),
        originalUrl: candidateUrl,
      };
    }
  }

  return { query: trimmed };
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function getWeiboVisitorCookie(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh && cachedVisitorCookie && cachedVisitorCookie.expiresAt > Date.now()) {
    return cachedVisitorCookie.cookie;
  }
  try {
    const gvRes = await fetchWithTimeout(
      'https://passport.weibo.com/visitor/genvisitor',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': DESKTOP_UA,
          Referer: 'https://passport.weibo.com/visitor/visitor',
        },
        body: 'cb=gen_callback&fp=%7B%22os%22%3A%221%22%2C%22browser%22%3A%22Chrome126%2C0%2C0%2C0%22%2C%22fonts%22%3A%22undefined%22%2C%22screenInfo%22%3A%221920*1080*24%22%2C%22plugins%22%3A%22%22%7D',
      },
      WEIBO_FETCH_TIMEOUT_MS
    );
    const gvText = await gvRes.text();
    const tidMatch = gvText.match(/"tid":"([^"]+)"/);
    if (!tidMatch?.[1]) return null;

    const incUrl = `https://passport.weibo.com/visitor/visitor?a=incarnate&t=${encodeURIComponent(tidMatch[1])}&w=2&c=095&gc=&cb=cross_domain&from=weibo&_rand=${Math.random()}`;
    const incRes = await fetchWithTimeout(
      incUrl,
      {
        headers: {
          'User-Agent': DESKTOP_UA,
          Referer: 'https://passport.weibo.com/visitor/visitor',
        },
      },
      WEIBO_FETCH_TIMEOUT_MS
    );
    const incText = await incRes.text();
    const subMatch = incText.match(/"sub":"([^"]+)"/);
    const subpMatch = incText.match(/"subp":"([^"]+)"/);
    if (!subMatch?.[1] || !subpMatch?.[1]) return null;

    const cookie = `SUB=${subMatch[1]}; SUBP=${subpMatch[1]}`;
    cachedVisitorCookie = {
      cookie,
      expiresAt: Date.now() + VISITOR_COOKIE_TTL_MS,
    };
    return cookie;
  } catch {
    return null;
  }
}

interface ParsedWeiboPhoto {
  id: string;
  thumbUrl: string;
  largeUrl: string;
  width?: number;
  height?: number;
}

interface ParsedWeiboPost {
  postId: string;
  actorName: string;
  weiboUid: string;
  postUrl: string;
  text: string;
  postedAt: string;
  sourceMode: 'direct' | 'web_index';
  isNew: boolean;
  photos: ParsedWeiboPhoto[];
  photoCount: number;
  citationTitle: string;
}

interface DirectCheckResult {
  profile: {
    weiboUid: string;
    name: string;
    chineseName: string;
    profileUrl: string;
    avatarUrl: string;
    verifiedReason: string;
    followersText: string;
  };
  posts: ParsedWeiboPost[];
}

const GENERIC_TAGS = new Set([
  'c-drama',
  'cdrama',
  'film',
  'music',
  'stage',
  'fashion',
  'editorial',
  'studio',
  'studios',
  'wuxia',
  'official',
  'actor',
  'actors',
  'actress',
  'weibo',
  'account',
  'accounts',
  'page',
  'pages',
  'hd',
  'photo',
  'photos',
]);

const HAS_CJK_REGEX = /[\u3400-\u9fff]/;
const chineseNameCache = new Map<string, string>();

interface SearchIntent {
  raw: string;
  coreName: string;
  normalizedCore: string;
  wantsStudio: boolean;
  isGeneric: boolean;
}

function normalizeIdentityText(input: string): string {
  return input
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .replace(/工作室官微|官方工作室|工作室|官微|官方/g, '')
    .replace(/\b(official|studio|studios|workshop|agency|weibo|account|accounts|page|pages|photos?|hd)\b/gi, '')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseSearchIntent(rawQuery: string): SearchIntent {
  const raw = rawQuery.trim();
  const lower = raw.toLowerCase();
  const wantsStudio = /\b(studio|studios|workshop|official|agency)\b|工作室|官微/i.test(raw);
  const coreName = raw
    .replace(/['’]s\b/g, '')
    .replace(/工作室官微|官方工作室|工作室|官微|官方/g, '')
    .replace(/\b(official|studio|studios|workshop|agency|weibo|account|accounts|page|pages|photos?|high\s+resolution|active\s+on|popular|top|chinese|drama|magazine|photoshoot|fashion\s+week|editorial|stars?)\b/gi, '')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const normalizedCore = coreName.toLowerCase();

  const isGeneric =
    !raw ||
    !normalizedCore ||
    lower.includes('popular chinese') ||
    lower.includes('active on weibo') ||
    lower.includes('top chinese') ||
    lower.includes('official actor studio') ||
    lower.includes('fashion magazine photoshoot') ||
    lower.includes('high resolution photos');

  return {
    raw,
    coreName,
    normalizedCore,
    wantsStudio,
    isGeneric,
  };
}

function extractSimplifiedTitle(rawTitle: string): string {
  return rawTitle
    .replace(/\s*[（(][^）)]*[）)]\s*$/g, '')
    .replace(/\s+/g, '')
    .trim();
}

async function resolveChineseNameViaWikipedia(englishName: string): Promise<string> {
  const key = englishName.toLowerCase().trim();
  if (!key || HAS_CJK_REGEX.test(key) || key.length < 2) return '';
  if (chineseNameCache.has(key)) {
    return chineseNameCache.get(key) || '';
  }

  try {
    const searchRes = await fetchWithTimeout(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        englishName.trim()
      )}&format=json&srlimit=2`,
      { headers: { 'User-Agent': 'CDramaMediaLens/1.0' } },
      4500
    );
    if (!searchRes.ok) return '';
    const searchJson = (await searchRes.json().catch(() => null)) as {
      query?: { search?: Array<{ title?: string }> };
    } | null;
    const bestTitle = searchJson?.query?.search?.[0]?.title;
    if (!bestTitle) return '';

    const llRes = await fetchWithTimeout(
      `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
        bestTitle
      )}&prop=langlinks&lllang=zh&format=json`,
      { headers: { 'User-Agent': 'CDramaMediaLens/1.0' } },
      4500
    );
    if (!llRes.ok) return '';
    const llJson = (await llRes.json().catch(() => null)) as {
      query?: {
        pages?: Record<string, { langlinks?: Array<{ '*': string }> }>;
      };
    } | null;
    const pages = llJson?.query?.pages ? Object.values(llJson.query.pages) : [];
    const zhTitleRaw = pages[0]?.langlinks?.[0]?.['*'] || '';
    if (!zhTitleRaw) return '';

    // Convert Traditional Chinese Wikipedia titles to Simplified Chinese (used by Weibo)
    let simplified = extractSimplifiedTitle(zhTitleRaw);
    try {
      const zhConvRes = await fetchWithTimeout(
        `https://zh.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
          zhTitleRaw
        )}&variant=zh-hans&format=json`,
        { headers: { 'User-Agent': 'CDramaMediaLens/1.0' } },
        3500
      );
      if (zhConvRes.ok) {
        const zhConvJson = (await zhConvRes.json().catch(() => null)) as {
          query?: {
            converted?: Array<{ to?: string }>;
            pages?: Record<string, { title?: string }>;
          };
        } | null;
        const conv = zhConvJson?.query?.converted?.[0]?.to;
        const pageTitle = zhConvJson?.query?.pages
          ? Object.values(zhConvJson.query.pages)[0]?.title
          : '';
        if (conv && HAS_CJK_REGEX.test(conv)) {
          simplified = extractSimplifiedTitle(conv);
        } else if (pageTitle && HAS_CJK_REGEX.test(pageTitle)) {
          simplified = extractSimplifiedTitle(pageTitle);
        }
      }
    } catch {
      // Keep original zh title if conversion lookup times out
    }

    if (chineseNameCache.size >= 200) {
      const firstKey = chineseNameCache.keys().next().value;
      if (firstKey) chineseNameCache.delete(firstKey);
    }
    chineseNameCache.set(key, simplified);
    return simplified;
  } catch {
    return '';
  }
}

async function searchWeiboUsersLive(query: string): Promise<Array<{ uid: string; nick: string; note: string }>> {
  if (!query.trim()) return [];
  const runSearch = async (cookie: string) => {
    const res = await fetchWithTimeout(
      `https://weibo.com/ajax/side/search?q=${encodeURIComponent(query.trim())}`,
      {
        headers: {
          'User-Agent': DESKTOP_UA,
          Referer: 'https://weibo.com/',
          Accept: 'application/json, text/plain, */*',
          Cookie: cookie,
        },
      },
      WEIBO_FETCH_TIMEOUT_MS
    );
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as {
      ok?: number;
      data?: {
        user?: Array<{ uid?: number | string; nick?: string; note?: string }>;
      };
    } | null;
    if (!json || json.ok !== 1) return null;
    const users = Array.isArray(json.data?.user) ? json.data.user : [];
    return users
      .filter((u) => u && NUMERIC_UID_REGEX.test(String(u.uid || '')) && u.nick)
      .slice(0, 8)
      .map((u) => ({
        uid: String(u.uid),
        nick: String(u.nick).slice(0, 120),
        note: String(u.note || '').slice(0, 200),
      }));
  };

  let cookie = await getWeiboVisitorCookie(false);
  if (!cookie) return [];
  let results = await runSearch(cookie);
  if (results === null) {
    cookie = await getWeiboVisitorCookie(true);
    if (cookie) results = await runSearch(cookie);
  }
  return results || [];
}

async function smartSearchWeiboUsers(
  rawQuery: string
): Promise<Array<{ uid: string; nick: string; note: string }>> {
  const intent = parseSearchIntent(rawQuery);
  if (intent.isGeneric) return [];

  const candidateQueries: string[] = [];
  const pushUnique = (val: string) => {
    const cleaned = val.trim();
    if (cleaned && !candidateQueries.includes(cleaned)) {
      candidateQueries.push(cleaned);
    }
  };

  if (HAS_CJK_REGEX.test(intent.raw)) {
    const coreZh = intent.coreName || intent.raw;
    if (intent.wantsStudio) {
      pushUnique(`${coreZh}工作室`);
      pushUnique(intent.raw);
      pushUnique(coreZh);
    } else {
      pushUnique(intent.raw);
      pushUnique(coreZh);
    }
  } else {
    const zhName = await resolveChineseNameViaWikipedia(intent.coreName);
    if (zhName) {
      if (intent.wantsStudio) {
        pushUnique(`${zhName}工作室`);
        pushUnique(zhName);
      } else {
        pushUnique(zhName);
      }
    }
    pushUnique(intent.coreName);
    pushUnique(intent.raw);
  }

  const seen = new Set<string>();
  const collected: Array<{ uid: string; nick: string; note: string }> = [];

  for (const q of candidateQueries.slice(0, 3)) {
    const hits = await searchWeiboUsersLive(q);
    for (const h of hits) {
      if (seen.has(h.uid)) continue;
      seen.add(h.uid);
      collected.push(h);
    }
    // If looking for a studio and we already got exact studio matches, stop early
    if (
      intent.wantsStudio &&
      collected.some((u) => u.nick.includes('工作室') || u.nick.toLowerCase().includes('studio'))
    ) {
      break;
    }
    // For general name searches, stop once we have solid live matches
    if (!intent.wantsStudio && collected.length >= 4) {
      break;
    }
  }

  if (intent.wantsStudio) {
    collected.sort((a, b) => {
      const aStudio = a.nick.includes('工作室') || a.nick.toLowerCase().includes('studio') ? 1 : 0;
      const bStudio = b.nick.includes('工作室') || b.nick.toLowerCase().includes('studio') ? 1 : 0;
      return bStudio - aStudio;
    });
  }

  return collected.slice(0, 10);
}

function scoreCuratedActorMatch(actor: CuratedActor, intent: SearchIntent): number {
  const core = intent.normalizedCore;
  if (!core) return 0;

  const actorCoreName = normalizeIdentityText(actor.name);
  const actorCoreZh = normalizeIdentityText(actor.chineseName);
  const compactCore = core.replace(/\s+/g, '');
  const compactName = actorCoreName.replace(/\s+/g, '');
  const compactZh = actorCoreZh.replace(/\s+/g, '');
  const isStudioEntry =
    actor.category === 'Official Studios' ||
    actor.name.toLowerCase().includes('studio') ||
    actor.chineseName.includes('工作室');

  let score = 0;

  if (
    compactName === compactCore ||
    compactZh === compactCore ||
    actor.name.toLowerCase() === intent.raw.toLowerCase() ||
    actor.chineseName.toLowerCase() === intent.raw.toLowerCase()
  ) {
    score = 100;
  } else if (
    (actorCoreName && (actorCoreName.includes(core) || (core.length >= 3 && core.includes(actorCoreName)))) ||
    (actorCoreZh && (actorCoreZh.includes(core) || (core.length >= 2 && core.includes(actorCoreZh))))
  ) {
    score = 80;
  } else {
    // Only check specific identity keywords, NEVER generic words like "studio" or "editorial"
    const specificKeywords = actor.keywords
      .map((k) => normalizeIdentityText(k))
      .filter((k) => k.length >= 2 && !GENERIC_TAGS.has(k));

    if (
      specificKeywords.some(
        (k) => k === core || k.replace(/\s+/g, '') === compactCore || k.includes(core) || (k.length >= 4 && core.includes(k))
      )
    ) {
      score = 65;
    }
  }

  if (score > 0 && intent.wantsStudio && isStudioEntry) {
    score += 20;
  }

  return score;
}

function matchCuratedActors(query: string, category: string): CuratedActor[] {
  const intent = parseSearchIntent(query);
  const cat = category.trim().toLowerCase();

  if (intent.isGeneric) {
    let list = VERIFIED_ACTORS;
    if (cat && cat !== 'all') {
      const byCat = list.filter(
        (a) =>
          a.category.toLowerCase().includes(cat) ||
          a.keywords.some((k) => cat.includes(k) || k.includes(cat))
      );
      if (byCat.length > 0) list = byCat;
    }
    return list;
  }

  // Specific search: strictly match identity (never return unrelated studios/actors!)
  const scored = VERIFIED_ACTORS.map((actor) => ({
    actor,
    score: scoreCuratedActorMatch(actor, intent),
  }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.map((entry) => entry.actor);
}

async function fetchWeiboAjaxStatus(
  mid: string,
  cookie: string
): Promise<{ text: string; createdAt: string; mblogid: string } | null> {
  if (!NUMERIC_UID_REGEX.test(mid)) return null;
  try {
    const res = await fetchWithTimeout(
      `https://weibo.com/ajax/statuses/show?id=${encodeURIComponent(mid)}`,
      {
        headers: {
          'User-Agent': DESKTOP_UA,
          Referer: 'https://weibo.com/',
          Accept: 'application/json, text/plain, */*',
          Cookie: cookie,
        },
      },
      6000
    );
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as {
      ok?: number;
      created_at?: string;
      mblogid?: string;
      text_raw?: string;
      text?: string;
    } | null;
    if (!json || json.ok !== 1) return null;
    return {
      text: stripHtml(String(json.text_raw || json.text || '')).slice(0, 950),
      createdAt: formatWeiboDate(json.created_at),
      mblogid: typeof json.mblogid === 'string' ? json.mblogid : '',
    };
  } catch {
    return null;
  }
}

async function tryDirectWeiboVisitorFetch(
  uid: string,
  knownPostIds: Set<string>,
  retried = false
): Promise<DirectCheckResult | null> {
  if (!NUMERIC_UID_REGEX.test(uid)) return null;
  const cookie = await getWeiboVisitorCookie(retried);
  if (!cookie) return null;

  const baseHeaders: Record<string, string> = {
    'User-Agent': DESKTOP_UA,
    Referer: `https://weibo.com/u/${uid}`,
    Accept: 'application/json, text/plain, */*',
    Cookie: cookie,
  };

  try {
    const [profileRes, wallRes] = await Promise.all([
      fetchWithTimeout(
        `https://weibo.com/ajax/profile/info?uid=${encodeURIComponent(uid)}`,
        { headers: baseHeaders },
        WEIBO_FETCH_TIMEOUT_MS
      ),
      fetchWithTimeout(
        `https://weibo.com/ajax/profile/getImageWall?uid=${encodeURIComponent(uid)}&sinceid=0&has_album=true`,
        {
          headers: {
            ...baseHeaders,
            Referer: `https://weibo.com/u/${uid}?tabtype=album`,
          },
        },
        WEIBO_FETCH_TIMEOUT_MS
      ),
    ]);

    if ((profileRes.status === 403 || wallRes.status === 403) && !retried) {
      return tryDirectWeiboVisitorFetch(uid, knownPostIds, true);
    }

    const profileJson = (await profileRes.json().catch(() => null)) as {
      ok?: number;
      data?: {
        user?: {
          idstr?: string;
          screen_name?: string;
          avatar_hd?: string;
          profile_image_url?: string;
          verified_reason?: string;
          description?: string;
          followers_count_str?: string;
          followers_count?: number;
        };
      };
    } | null;

    if (!profileJson || profileJson.ok !== 1 || !profileJson.data?.user?.screen_name) {
      if (!retried) return tryDirectWeiboVisitorFetch(uid, knownPostIds, true);
      return null;
    }

    const user = profileJson.data.user;
    const screenName = String(user.screen_name).slice(0, 120);
    const rawAvatar = user.avatar_hd || user.profile_image_url || '';
    const safeAvatar = isSafeSinaImgUrl(rawAvatar)?.toString() || '';

    const wallJson = (await wallRes.json().catch(() => null)) as {
      ok?: number;
      data?: {
        list?: Array<{
          pid?: string;
          mid?: string;
          timeline_year?: string;
          timeline_month?: string;
          type?: string;
        }>;
      };
    } | null;

    const wallList = Array.isArray(wallJson?.data?.list) ? wallJson.data.list : [];
    const grouped = new Map<
      string,
      {
        mid: string;
        year?: string;
        month?: string;
        photos: ParsedWeiboPhoto[];
      }
    >();

    for (const item of wallList) {
      if (!item || !item.pid || !item.mid) continue;
      if (item.type && item.type !== 'pic' && item.type !== 'livephoto') continue;
      const pid = String(item.pid).replace(/[^a-zA-Z0-9_-]/g, '');
      const mid = sanitizeId(String(item.mid), '');
      if (!pid || !mid) continue;

      if (!grouped.has(mid)) {
        if (grouped.size >= 6) continue;
        grouped.set(mid, {
          mid,
          year: item.timeline_year,
          month: item.timeline_month,
          photos: [],
        });
      }
      const group = grouped.get(mid)!;
      if (group.photos.length >= 18) continue;

      const thumbUrl = `https://wx1.sinaimg.cn/mw690/${pid}.jpg`;
      const largeUrl = `https://wx1.sinaimg.cn/large/${pid}.jpg`;
      group.photos.push({
        id: sanitizeId(pid, `${mid}_${group.photos.length + 1}`),
        thumbUrl,
        largeUrl,
      });
    }

    const groups = Array.from(grouped.values());
    const enrichedDetails = await Promise.all(
      groups.slice(0, 5).map((g) => fetchWeiboAjaxStatus(g.mid, cookie))
    );

    const posts: ParsedWeiboPost[] = groups.map((g, idx) => {
      const detail = enrichedDetails[idx] || null;
      const postUrl = detail?.mblogid
        ? `https://weibo.com/${encodeURIComponent(uid)}/${encodeURIComponent(detail.mblogid)}`
        : `https://weibo.com/u/${encodeURIComponent(uid)}?tabtype=album`;
      const isNew = knownPostIds.size > 0 ? !knownPostIds.has(g.mid) : true;
      return {
        postId: g.mid,
        actorName: screenName,
        weiboUid: uid,
        postUrl,
        text:
          detail?.text ||
          `Public Weibo photo set (${g.photos.length} photo${g.photos.length === 1 ? '' : 's'})`,
        postedAt: detail?.createdAt || formatWeiboDate(undefined, g.year, g.month),
        sourceMode: 'direct',
        isNew,
        photos: g.photos,
        photoCount: g.photos.length,
        citationTitle: `${screenName} on Weibo`,
      };
    });

    const curated = VERIFIED_ACTORS.find((a) => a.weiboUid === uid);

    return {
      profile: {
        weiboUid: uid,
        name: curated?.name || screenName,
        chineseName: screenName,
        profileUrl: `https://weibo.com/u/${uid}`,
        avatarUrl: safeAvatar,
        verifiedReason:
          stripHtml(String(user.verified_reason || user.description || curated?.description || '')).slice(0, 220),
        followersText: formatFollowers(user.followers_count_str || user.followers_count),
      },
      posts,
    };
  } catch {
    return null;
  }
}

function extractCitationsFromInteraction(interaction: {
  steps?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      annotations?: Array<{ type?: string; url?: string; title?: string }>;
    }>;
  }>;
}): Array<{ url: string; title?: string }> {
  const seen = new Set<string>();
  const citations: Array<{ url: string; title?: string }> = [];
  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann.type === 'url_citation' && ann.url && isSafeExternalUrl(ann.url) && !seen.has(ann.url)) {
              seen.add(ann.url);
              citations.push({
                url: ann.url,
                title: typeof ann.title === 'string' ? ann.title.slice(0, 140) : undefined,
              });
            }
          }
        }
      }
    }
  }
  return citations.slice(0, 10);
}

function safeParseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  const tryParse = (s: string): T | null => {
    try {
      return JSON.parse(s) as T;
    } catch {
      return null;
    }
  };
  const direct = tryParse(trimmed);
  if (direct !== null) return direct;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    const parsed = tryParse(fenced[1].trim());
    if (parsed !== null) return parsed;
  }
  const objStart = trimmed.indexOf('{');
  const objEnd = trimmed.lastIndexOf('}');
  if (objStart >= 0 && objEnd > objStart) {
    const parsed = tryParse(trimmed.slice(objStart, objEnd + 1));
    if (parsed !== null) return parsed;
  }
  return fallback;
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return {
      status: 502,
      message: 'Please check your Gemini API key configuration in Settings > Secrets.',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      message:
        'Live web search quota was reached, so try pasting a direct Weibo URL or picking a verified actor in Discover.',
    };
  }
  return {
    status: 502,
    message: 'Could not reach the public web index right now. Try pasting a direct Weibo URL instead.',
  };
}

function stableHashId(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `web_${(h >>> 0).toString(36)}`;
}

async function fetchImageWithValidatedRedirects(initialUrl: URL, maxRedirects = 2): Promise<globalThis.Response> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const response = await fetchWithTimeout(
      currentUrl.toString(),
      {
        headers: {
          'User-Agent': DESKTOP_UA,
          Referer: 'https://weibo.com/',
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        },
        redirect: 'manual',
      },
      12000
    );

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new Error('Image redirect missing location header');
      }
      const nextParsed = isSafeSinaImgUrl(new URL(location, currentUrl).toString());
      if (!nextParsed) {
        throw new Error('Redirect target blocked');
      }
      currentUrl = nextParsed;
      continue;
    }

    return response;
  }
  throw new Error('Too many image redirects');
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Safe Weibo image proxy & direct download endpoint
  app.get('/api/weibo/image', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const isDownload = req.query.download === '1';
    const rawFilename = typeof req.query.filename === 'string' ? req.query.filename : 'weibo_photo.jpg';

    const validatedUrl = isSafeSinaImgUrl(rawUrl);
    if (!validatedUrl) {
      res.status(400).json({ error: 'Only verified Weibo sinaimg.cn image URLs are allowed.' });
      return;
    }

    try {
      const imgRes = await fetchImageWithValidatedRedirects(validatedUrl);
      if (!imgRes.ok) {
        res.status(imgRes.status === 404 ? 404 : 502).json({ error: 'Image could not be retrieved from Weibo CDN.' });
        return;
      }

      const contentType = imgRes.headers.get('content-type') ?? '';
      if (!contentType.startsWith('image/')) {
        res.status(415).json({ error: 'Remote resource is not an image.' });
        return;
      }

      const contentLength = Number(imgRes.headers.get('content-length') || 0);
      if (contentLength > MAX_IMAGE_BYTES) {
        res.status(413).json({ error: 'Image exceeds maximum download size.' });
        return;
      }

      const arrayBuffer = await imgRes.arrayBuffer();
      if (arrayBuffer.byteLength > MAX_IMAGE_BYTES) {
        res.status(413).json({ error: 'Image exceeds maximum download size.' });
        return;
      }

      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      if (isDownload) {
        const safeName = sanitizeFilename(rawFilename);
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      }

      res.send(Buffer.from(arrayBuffer));
    } catch {
      res.status(502).json({ error: 'Failed to proxy Weibo image.' });
    }
  });

  // Check a public Weibo actor page via anonymous visitor cookie (no account & no Gemini quota needed!)
  app.post('/api/weibo/check', async (req: Request, res: Response) => {
    const rawInput = typeof req.body?.input === 'string' ? req.body.input.trim().slice(0, 300) : '';
    const hintName = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : '';
    const hintChineseName = typeof req.body?.chineseName === 'string' ? req.body.chineseName.trim().slice(0, 120) : '';
    const rawKnownIds = Array.isArray(req.body?.knownPostIds) ? req.body.knownPostIds : [];
    const knownPostIds = new Set<string>(
      rawKnownIds.filter((x: unknown): x is string => typeof x === 'string').slice(0, 60)
    );

    if (!rawInput && !hintName) {
      res.status(400).json({ error: 'Provide a Weibo profile URL, numeric UID, or actor name.' });
      return;
    }

    const parsed = parseWeiboInput(rawInput || hintName);
    const checkedAt = new Date().toISOString();

    // Step 1: Resolve numeric UID directly, from verified catalog (strict identity match), or via live Weibo + Chinese-name search
    let resolvedUid = parsed.uid || '';
    if (!resolvedUid) {
      const lookupTerm = hintChineseName || parsed.screenName || hintName || parsed.query;
      const curatedMatches = matchCuratedActors(lookupTerm, 'All');
      if (curatedMatches[0] && !parseSearchIntent(lookupTerm).isGeneric) {
        resolvedUid = curatedMatches[0].weiboUid;
      } else {
        const liveUsers = await smartSearchWeiboUsers(lookupTerm);
        if (liveUsers[0]?.uid) {
          resolvedUid = liveUsers[0].uid;
        }
      }
    }

    // Step 2: Fetch real profile + image wall + post captions directly from Weibo using anonymous visitor cookie
    if (resolvedUid) {
      const directResult = await tryDirectWeiboVisitorFetch(resolvedUid, knownPostIds);
      if (directResult) {
        res.json({
          profile: {
            ...directResult.profile,
            name: hintName || directResult.profile.name,
            chineseName: directResult.profile.chineseName || hintChineseName,
          },
          posts: directResult.posts,
          sourceMode: 'direct',
          note: `Fetched directly from Weibo public gallery (${directResult.posts.reduce((n, p) => n + p.photos.length, 0)} photos across ${directResult.posts.length} posts).`,
          citations: [{ url: directResult.profile.profileUrl, title: `${directResult.profile.name} — Weibo` }],
          checkedAt,
        });
        return;
      }
    }

    // Step 3: Optional fallback to Gemini Search Grounding only if direct Weibo fetch could not resolve/load
    if (!process.env.GEMINI_API_KEY) {
      res.status(404).json({
        error: 'Could not find a public Weibo photo feed for that input. Try pasting the numeric UID (weibo.com/u/...).',
      });
      return;
    }

    const targetLabel = [hintName, hintChineseName, parsed.screenName, parsed.uid, parsed.query]
      .filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx)
      .join(' ');

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Search Google for the official public Weibo page and most recent public photo updates for: "${targetLabel}".
Return strictly valid JSON:
{
  "profile": { "weiboUid": "", "name": "", "chineseName": "", "profileUrl": "", "verifiedReason": "", "followersText": "" },
  "posts": [{ "title": "", "text": "", "postedAt": "", "postUrl": "", "photoCountEstimate": 0, "citationTitle": "" }]
}
Do NOT invent fake URLs or image URLs.`,
        tools: [{ type: 'google_search' }],
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
        },
      });

      const citations = extractCitationsFromInteraction(
        interaction as {
          steps?: Array<{
            type?: string;
            content?: Array<{
              type?: string;
              annotations?: Array<{ type?: string; url?: string; title?: string }>;
            }>;
          }>;
        }
      );

      const fallbackParsed = {
        profile: {
          weiboUid: parsed.uid || sanitizeId(parsed.screenName || parsed.query, 'actor'),
          name: hintName || parsed.screenName || parsed.query,
          chineseName: hintChineseName || '',
          profileUrl: parsed.originalUrl || `https://s.weibo.com/user?q=${encodeURIComponent(targetLabel)}`,
          verifiedReason: '',
          followersText: '',
        },
        posts: [] as Array<{
          title?: string;
          text?: string;
          postedAt?: string;
          postUrl?: string;
          photoCountEstimate?: number;
          citationTitle?: string;
        }>,
      };

      const data = safeParseJson(interaction.output_text, fallbackParsed);
      const rawUid = parsed.uid || (NUMERIC_UID_REGEX.test(data.profile?.weiboUid || '') ? data.profile.weiboUid : '');
      const finalUid = rawUid || sanitizeId(data.profile?.weiboUid || parsed.screenName || parsed.query, 'actor');
      const safeProfileUrl = isSafeWeiboUrl(data.profile?.profileUrl || '')
        ? data.profile.profileUrl
        : parsed.originalUrl && isSafeWeiboUrl(parsed.originalUrl)
        ? parsed.originalUrl
        : rawUid
        ? `https://weibo.com/u/${rawUid}`
        : 'https://weibo.com';

      const actorDisplayName = (hintName || data.profile?.name || parsed.screenName || parsed.query).slice(0, 120);
      const mappedPosts: ParsedWeiboPost[] = (Array.isArray(data.posts) ? data.posts : [])
        .slice(0, 6)
        .map((p, idx) => {
          const title = String(p?.title || '').trim();
          const summary = String(p?.text || '').trim();
          const finalPostUrl =
            typeof p?.postUrl === 'string' && isSafeExternalUrl(p.postUrl)
              ? p.postUrl
              : citations[idx]?.url || citations[0]?.url || safeProfileUrl;
          const postId = stableHashId(`${finalUid}|${title}|${p?.postedAt || ''}`);
          return {
            postId,
            actorName: actorDisplayName,
            weiboUid: finalUid,
            postUrl: finalPostUrl,
            text: [title, summary].filter(Boolean).join(' — ').slice(0, 950) || `Recent update for ${actorDisplayName}.`,
            postedAt: String(p?.postedAt || 'Recent web result').slice(0, 80),
            sourceMode: 'web_index' as const,
            isNew: knownPostIds.size > 0 ? !knownPostIds.has(postId) : true,
            photos: [],
            photoCount: Math.max(0, Math.min(18, Number(p?.photoCountEstimate) || 0)),
            citationTitle: String(p?.citationTitle || citations[idx]?.title || 'Public web source').slice(0, 180),
          };
        });

      res.json({
        profile: {
          weiboUid: finalUid,
          name: actorDisplayName,
          chineseName: String(data.profile?.chineseName || hintChineseName || '').slice(0, 120),
          profileUrl: safeProfileUrl,
          avatarUrl: '',
          verifiedReason: String(data.profile?.verifiedReason || '').slice(0, 220),
          followersText: String(data.profile?.followersText || '').slice(0, 50),
        },
        posts: mappedPosts,
        sourceMode: 'web_index',
        note: 'Checked via public web index. Open links to view original photos on Weibo.',
        citations,
        checkedAt,
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Discover popular actor Weibo accounts: Live Weibo Search + Live-Verified Actor Catalog (Zero Gemini quota required!)
  app.post('/api/weibo/discover', async (req: Request, res: Response) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 160) : '';
    const category = typeof req.body?.category === 'string' ? req.body.category.trim().slice(0, 60) : 'All';

    const intent = parseSearchIntent(query);
    const curatedMatches = matchCuratedActors(query, category);
    const liveUsers = !intent.isGeneric ? await smartSearchWeiboUsers(query) : [];

    const seenUids = new Set<string>();
    const combined: Array<{
      name: string;
      chineseName: string;
      weiboUid: string;
      profileUrl: string;
      category: string;
      description: string;
      recentNote: string;
      sourceUrl?: string;
      sourceTitle?: string;
    }> = [];

    // Live Weibo search matches first for specific user queries
    for (const u of liveUsers) {
      if (seenUids.has(u.uid)) continue;
      seenUids.add(u.uid);
      const curatedInfo = VERIFIED_ACTORS.find((a) => a.weiboUid === u.uid);
      const isStudioNick = u.nick.includes('工作室') || u.nick.toLowerCase().includes('studio');
      combined.push({
        name: curatedInfo?.name || u.nick,
        chineseName: u.nick,
        weiboUid: u.uid,
        profileUrl: `https://weibo.com/u/${u.uid}`,
        category:
          curatedInfo?.category ||
          (isStudioNick ? 'Official Studios' : category !== 'All' ? category : 'C-Drama Leads'),
        description:
          curatedInfo?.description || u.note || `Public Weibo account matching "${query}".`,
        recentNote:
          curatedInfo?.recentNote || 'Direct public photo gallery available without an account.',
        sourceUrl: `https://weibo.com/u/${u.uid}`,
        sourceTitle: `${u.nick} — Weibo`,
      });
    }

    // Strictly matched curated actors next (for generic browse prompts, returns the category catalog)
    for (const a of curatedMatches) {
      if (seenUids.has(a.weiboUid)) continue;
      seenUids.add(a.weiboUid);
      combined.push({
        name: a.name,
        chineseName: a.chineseName,
        weiboUid: a.weiboUid,
        profileUrl: `https://weibo.com/u/${a.weiboUid}`,
        category: a.category,
        description: a.description,
        recentNote: a.recentNote,
        sourceUrl: `https://weibo.com/u/${a.weiboUid}`,
        sourceTitle: `${a.chineseName} — Weibo`,
      });
    }

    if (combined.length > 0) {
      res.json({
        results: combined.slice(0, 12),
        citations: [
          {
            url: 'https://weibo.com',
            title: 'Verified public Weibo profiles (no account needed)',
          },
        ],
      });
      return;
    }

    // Only attempt Gemini search fallback if neither live Weibo search nor verified catalog matched
    if (!process.env.GEMINI_API_KEY) {
      res.json({ results: [], citations: [] });
      return;
    }

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Find 5 popular actors or studios on Weibo matching "${query}" (${category}). Return JSON: { "results": [{ "name": "", "chineseName": "", "weiboUid": "", "profileUrl": "", "category": "", "description": "", "recentNote": "" }] }.`,
        tools: [{ type: 'google_search' }],
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
        },
      });
      const citations = extractCitationsFromInteraction(
        interaction as {
          steps?: Array<{
            type?: string;
            content?: Array<{
              type?: string;
              annotations?: Array<{ type?: string; url?: string; title?: string }>;
            }>;
          }>;
        }
      );
      const parsed = safeParseJson<{ results?: Array<Record<string, string>> }>(interaction.output_text, {
        results: [],
      });
      const results = (Array.isArray(parsed.results) ? parsed.results : [])
        .slice(0, 8)
        .filter((item) => item && typeof item.name === 'string' && item.name.trim())
        .map((item, idx) => {
          const verifiedUid = NUMERIC_UID_REGEX.test(item.weiboUid || '') ? String(item.weiboUid) : '';
          const safeUrl = isSafeWeiboUrl(item.profileUrl || '')
            ? item.profileUrl
            : verifiedUid
            ? `https://weibo.com/u/${verifiedUid}`
            : `https://s.weibo.com/user?q=${encodeURIComponent(item.chineseName || item.name)}`;
          return {
            name: String(item.name).slice(0, 120),
            chineseName: String(item.chineseName || '').slice(0, 120),
            weiboUid: verifiedUid || sanitizeId(item.name.toLowerCase(), `actor_${idx}`),
            profileUrl: safeUrl,
            category: String(item.category || category || 'C-Drama Leads').slice(0, 60),
            description: String(item.description || '').slice(0, 220),
            recentNote: String(item.recentNote || '').slice(0, 200),
            sourceUrl: citations[idx]?.url || citations[0]?.url,
            sourceTitle: citations[idx]?.title || citations[0]?.title,
          };
        });
      res.json({ results, citations });
    } catch {
      res.json({
        results: [],
        citations: [],
        note: 'Try searching by Chinese name or pasting a direct weibo.com/u/... URL.',
      });
    }
  });

  // Mount Vite middleware in dev or static build in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, HOST, () => {
    console.log(`CDrama Media Lens server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
