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

export async function searchYouTube(query: string, signal?: AbortSignal): Promise<SearchResult[]> {
  const res = await fetch(`/api/search?q=${encodeURIComponent(query)}&limit=24`, { signal });
  let data: { items?: SearchResult[]; error?: string } | null = null;
  try {
    data = (await res.json()) as { items?: SearchResult[]; error?: string };
  } catch {
    data = null;
  }
  if (!res.ok || !data) {
    throw new Error(
      data?.error ||
        'Search is unavailable. Run the app with "npm run dev" (or "npm run preview") so the local search endpoint is active.',
    );
  }
  return data.items ?? [];
}
