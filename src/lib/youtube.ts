import type { SearchResult, Track } from '../types';

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/** Extract the 11-character video id from almost any YouTube URL (or a bare id). */
export function parseYouTubeId(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  if (YT_ID_RE.test(raw)) return raw;

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\.|^m\.|^music\./i, '').toLowerCase();
  if (!/(^|\.)youtube\.com$|^youtu\.be$|^youtube-nocookie\.com$/.test(host)) return null;

  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0];
    return id && YT_ID_RE.test(id) ? id : null;
  }
  const v = url.searchParams.get('v');
  if (v && YT_ID_RE.test(v)) return v;

  const parts = url.pathname.split('/').filter(Boolean);
  if (parts.length >= 2 && ['shorts', 'embed', 'live', 'v', 'e'].includes(parts[0])) {
    const id = parts[1];
    return YT_ID_RE.test(id) ? id : null;
  }
  return null;
}

export function thumbUrl(videoId: string, quality: 'mq' | 'hq' | 'max' = 'hq'): string {
  if (quality === 'max') return `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`;
  if (quality === 'mq') return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

let apiPromise: Promise<any> | null = null;

/** Load the official YouTube IFrame Player API once. */
export function loadYouTubeApi(): Promise<any> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;

  apiPromise = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      if (window.YT?.Player) resolve(window.YT);
      else reject(new Error('YouTube API failed to initialise'));
    };
    if (!document.querySelector('script[data-yt-iframe-api]')) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.dataset.ytIframeApi = 'true';
      tag.onerror = () => reject(new Error('Could not load the YouTube IFrame API'));
      document.head.appendChild(tag);
    }
    // Safety timeout so the UI does not hang forever if the API is blocked.
    window.setTimeout(() => {
      if (window.YT?.Player) resolve(window.YT);
    }, 12000);
  });
  apiPromise.catch(() => {
    apiPromise = null;
  });
  return apiPromise;
}

const NOISE_WORDS =
  /(official|lyric|lyrics|audio|video|visualizer|visualiser|music\s*video|hd|hq|4k|8k|remaster(ed)?|live|performance|mv|m\/v|colou?red|explicit|clean|audio\s*only|with\s*lyrics|eng\s*sub|sub\s*indo|full\s*song|full\s*video|teaser|trailer|behind\s*the\s*scenes|making|out\s*now|official\s*music\s*video|official\s*video|official\s*audio|official\s*lyric\s*video|on\s*spotify|apple\s*music)/i;

function stripBrackets(text: string): string {
  return text
    .replace(/[\(\[]([^\)\]]*)[\)\]]/g, (match, inner: string) => (NOISE_WORDS.test(inner) ? ' ' : match))
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Turn a YouTube title + channel name into an approximate "Artist" and "Song title",
 * which is what we send to the lyrics API.
 */
export function parseYouTubeTitle(
  rawTitle: string,
  rawAuthor = '',
): { title: string; artist: string } {
  let t = rawTitle
    .replace(/[\u201c\u201d\u2018\u2019]/g, (c) => ({ '\u201c': '"', '\u201d': '"', '\u2018': "'", '\u2019': "'" }[c] ?? c))
    .replace(/\s+/g, ' ')
    .trim();

  // Strip a leading track number like "01 - " / "01. "
  t = t.replace(/^\d{1,2}[.)]\s+/, '');

  // Remove noise-only bracketed segments, repeatedly (nested-ish cases).
  let prev = '';
  while (prev !== t) {
    prev = t;
    t = stripBrackets(t);
  }

  t = t.replace(/\s*\|\s*.*$/, '').trim();

  let artist = '';
  let title = t;

  const dashSplit = t.split(/\s+[-–—]\s+/);
  if (dashSplit.length >= 2) {
    artist = dashSplit[0].trim();
    title = dashSplit.slice(1).join(' - ').trim();
  } else {
    const colonSplit = t.split(/\s*:\s+/);
    if (colonSplit.length >= 2 && colonSplit[0].length <= 30) {
      artist = colonSplit[0].trim();
      title = colonSplit.slice(1).join(': ').trim();
    }
  }

  if (!artist) {
    let a = rawAuthor.trim();
    if (/\s*-\s*Topic$/i.test(a)) a = a.replace(/\s*-\s*Topic$/i, '');
    a = a.replace(/\s*(Official|VEVO|Music)$/i, '').trim();
    artist = a;
  }

  // Drop "(feat. X)" / "ft. X" from the title (and keep it out of the artist).
  title = title.replace(/\s*[\(\[]?\s*(feat\.?|ft\.?|featuring)\s+[^\)\]]*[\)\]]?/i, '').trim();
  artist = artist.replace(/\s*[\(\[]?\s*(feat\.?|ft\.?|featuring)\s+.*$/i, '').trim();

  title = title.replace(/[\s\-–—|]+$/g, '').replace(/^[\s\-–—|]+/g, '').trim();

  if (!title) title = rawTitle.trim() || 'Unknown title';
  if (!artist || /^youtube$/i.test(artist)) artist = '';
  return { title, artist };
}

export type OEmbedData = {
  title: string;
  author_name: string;
  author_url?: string;
  thumbnail_url?: string;
};

export async function fetchOEmbed(videoId: string): Promise<OEmbedData | null> {
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(
        `https://www.youtube.com/watch?v=${videoId}`,
      )}&format=json`,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as OEmbedData;
    if (!data || typeof data.title !== 'string') return null;
    return data;
  } catch {
    return null;
  }
}

export function trackFromVideo(
  videoId: string,
  oembed?: OEmbedData | null,
  fallbackTitle?: string,
  fallbackAuthor?: string,
): Track {
  const rawTitle = oembed?.title ?? fallbackTitle ?? `YouTube video ${videoId}`;
  const rawArtist = oembed?.author_name ?? fallbackAuthor ?? '';
  const { title, artist } = parseYouTubeTitle(rawTitle, rawArtist);
  return {
    id: `yt:${videoId}`,
    videoId,
    title,
    artist: artist || 'Unknown artist',
    thumbnail: thumbUrl(videoId, 'hq'),
    rawTitle,
    rawArtist,
  };
}

export function trackFromSearchResult(r: SearchResult): Track {
  const { title, artist } = parseYouTubeTitle(r.title, r.author);
  return {
    id: `yt:${r.videoId}`,
    videoId: r.videoId,
    title,
    artist: artist || 'Unknown artist',
    thumbnail: thumbUrl(r.videoId, 'hq'),
    duration: r.duration ?? undefined,
    rawTitle: r.title,
    rawArtist: r.author,
  };
}

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/** Public CORS-enabled YouTube front-ends used when no local /api backend exists
 *  (for example on static hosting such as GitHub Pages). */
const INVIDIOUS_INSTANCES = [
  'https://invidious.f5.si',
  'https://yt.chocolatemoo53.com',
];
const PIPED_INSTANCES = [
  'https://api.piped.private.coffee',
  'https://pipedapi.ducks.party',
];

type InvidiousItem = {
  videoId?: string;
  title?: string;
  author?: string;
  lengthSeconds?: number;
  viewCount?: number;
  publishedText?: string;
  liveNow?: boolean;
  videoThumbnails?: Array<{ url?: string; quality?: string }>;
};

type PipedItem = {
  url?: string;
  title?: string;
  uploaderName?: string;
  duration?: number;
  views?: number;
  uploadedDate?: string;
  thumbnail?: string;
  isLive?: boolean;
  type?: string;
};

function durationLabel(seconds: number | null): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
    : `${m}:${String(r).padStart(2, '0')}`;
}

function viewsLabel(count: number | undefined | null): string | null {
  if (typeof count !== 'number' || !Number.isFinite(count) || count <= 0) return null;
  if (count >= 1e9) return `${(count / 1e9).toFixed(1).replace(/\.0$/, '')}B views`;
  if (count >= 1e6) return `${(count / 1e6).toFixed(1).replace(/\.0$/, '')}M views`;
  if (count >= 1e3) return `${(count / 1e3).toFixed(1).replace(/\.0$/, '')}K views`;
  return `${count} views`;
}

function fromInvidious(list: InvidiousItem[]): SearchResult[] {
  const out: SearchResult[] = [];
  const seen = new Set<string>();
  for (const it of list) {
    if (!it || typeof it.videoId !== 'string' || !VIDEO_ID_RE.test(it.videoId)) continue;
    if (it.liveNow || seen.has(it.videoId)) continue;
    seen.add(it.videoId);
    const duration =
      typeof it.lengthSeconds === 'number' && it.lengthSeconds > 0 ? it.lengthSeconds : null;
    const thumbs = Array.isArray(it.videoThumbnails) ? it.videoThumbnails : [];
    const thumb =
      thumbs.find((t) => t?.quality === 'high' || t?.quality === 'medium')?.url ??
      thumbs[0]?.url ??
      '';
    out.push({
      videoId: it.videoId,
      title: it.title || 'Untitled',
      author: it.author || '',
      duration,
      durationText: durationLabel(duration),
      thumbnail: /^https?:\/\//.test(thumb)
        ? thumb
        : `https://i.ytimg.com/vi/${it.videoId}/mqdefault.jpg`,
      views: viewsLabel(it.viewCount),
      published: it.publishedText || null,
    });
  }
  return out;
}

function fromPiped(items: PipedItem[]): SearchResult[] {
  const out: SearchResult[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    if (!it || typeof it.url !== 'string') continue;
    if (it.type && it.type !== 'video' && it.type !== 'stream') continue;
    if (it.isLive) continue;
    const match = /(?:[?&]v=|youtu\.be\/|\/watch\/|\/video\/)([A-Za-z0-9_-]{11})/.exec(it.url);
    const id = match?.[1] ?? it.url.split('/').pop() ?? '';
    if (!VIDEO_ID_RE.test(id) || seen.has(id)) continue;
    seen.add(id);
    const duration =
      typeof it.duration === 'number' && it.duration > 0 ? it.duration : null;
    out.push({
      videoId: id,
      title: it.title || 'Untitled',
      author: it.uploaderName || '',
      duration,
      durationText: durationLabel(duration),
      thumbnail:
        typeof it.thumbnail === 'string' && /^https?:\/\//.test(it.thumbnail)
          ? it.thumbnail
          : `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
      views: viewsLabel(it.views),
      published: it.uploadedDate || null,
    });
  }
  return out;
}

async function fetchJson(
  url: string,
  signal: AbortSignal | undefined,
  timeoutMs = 9000,
): Promise<unknown> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  const forwardAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      window.clearTimeout(timeout);
      throw new DOMException('Aborted', 'AbortError');
    }
    signal.addEventListener('abort', forwardAbort, { once: true });
  }
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    window.clearTimeout(timeout);
    signal?.removeEventListener('abort', forwardAbort);
  }
}

async function searchInvidious(
  base: string,
  query: string,
  signal?: AbortSignal,
): Promise<SearchResult[]> {
  const url = `${base}/api/v1/search?q=${encodeURIComponent(query)}&type=video&page=1`;
  const data = await fetchJson(url, signal);
  if (!Array.isArray(data)) return [];
  return fromInvidious(data as InvidiousItem[]);
}

async function searchPiped(
  base: string,
  query: string,
  signal?: AbortSignal,
): Promise<SearchResult[]> {
  const url = `${base}/search?q=${encodeURIComponent(query)}&filter=videos`;
  const data = await fetchJson(url, signal);
  const items = (data as { items?: PipedItem[] } | null)?.items;
  if (!Array.isArray(items)) return [];
  return fromPiped(items);
}

export async function searchYouTube(query: string, signal?: AbortSignal): Promise<SearchResult[]> {
  // 1) Local dev/preview endpoint (scrapes YouTube server-side).
  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(query)}&limit=24`, { signal });
    if (res.ok) {
      const data = (await res.json()) as { items?: SearchResult[] };
      if (Array.isArray(data?.items)) return data.items.slice(0, 30);
    }
  } catch (err) {
    if (signal?.aborted) throw err;
    // Static hosting or local endpoint unavailable — fall through to public mirrors.
  }

  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

  // 2) Public CORS-friendly mirrors, queried in parallel; the fastest non-empty reply wins.
  const tasks: Array<Promise<SearchResult[]>> = [
    ...INVIDIOUS_INSTANCES.map((base) => searchInvidious(base, query, signal)),
    ...PIPED_INSTANCES.map((base) => searchPiped(base, query, signal)),
  ].map(async (task) => {
    const items = await task;
    if (!items.length) throw new Error('No results');
    return items.slice(0, 30);
  });

  try {
    return await Promise.any(tasks);
  } catch {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    throw new Error(
      'Search is unavailable right now. Check your internet connection and try again in a moment.',
    );
  }
}
