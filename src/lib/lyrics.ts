import type { LyricCandidate, LyricLine, LyricsResult } from '../types';

/**
 * Real-time lyrics are provided by LRCLIB (https://lrclib.net) — a free, open,
 * CORS-enabled lyrics database with time-synced (LRC) lyrics.
 */

export type LrclibRecord = {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string | null;
  duration: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
};

const LRCLIB = 'https://lrclib.net/api';

/** Parse an LRC string into time-sorted lyric lines (seconds). */
export function parseLrc(lrc: string): LyricLine[] {
  const out: LyricLine[] = [];
  const timeTag = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
  for (const rawLine of lrc.split(/\r?\n/)) {
    const text = rawLine
      .replace(/<\[?(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]?>/g, '') // enhanced/word-level tags
      .replace(timeTag, '')
      .trim();
    timeTag.lastIndex = 0;
    const stamps: number[] = [];
    let m: RegExpExecArray | null;
    while ((m = timeTag.exec(rawLine)) !== null) {
      const min = parseInt(m[1], 10);
      const sec = parseInt(m[2], 10);
      let frac = 0;
      if (m[3] !== undefined) {
        frac = parseInt(m[3], 10) / Math.pow(10, m[3].length);
      }
      stamps.push(min * 60 + sec + frac);
    }
    if (!stamps.length || !text) continue;
    for (const t of stamps) out.push({ time: t, text });
  }
  out.sort((a, b) => a.time - b.time);
  // Drop lines that repeat at the same timestamp (duplicate/bilingual rows)
  return out.filter(
    (l, i) =>
      i === 0 ||
      Math.abs(l.time - out[i - 1].time) > 0.02 ||
      l.text.toLowerCase() !== out[i - 1].text.toLowerCase(),
  );
}

export function recordToResult(rec: LrclibRecord): LyricsResult {
  const base = {
    trackName: rec.trackName,
    artistName: rec.artistName,
    albumName: rec.albumName ?? undefined,
  };
  if (rec.syncedLyrics) {
    const lines = parseLrc(rec.syncedLyrics);
    if (lines.length > 0) return { status: 'synced', lines, ...base };
  }
  if (rec.instrumental) return { status: 'instrumental', ...base };
  if (rec.plainLyrics && rec.plainLyrics.trim()) {
    return { status: 'plain', text: rec.plainLyrics.trim(), ...base };
  }
  return { status: 'none' };
}

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'of', 'in', 'on', 'to', 'for', 'with', 'by', 'feat', 'ft',
  'featuring', 'official', 'video', 'lyrics', 'lyric', 'audio', 'music', 'mv', 'hd',
  'hq', 'remastered', 'version', 'from', 'vs', 'x',
]);

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(s: string): string[] {
  return normalize(s)
    .split(' ')
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
}

function titleSimilarity(queryTitle: string, candidateTitle: string): number {
  const qn = normalize(queryTitle);
  const cn = normalize(candidateTitle);
  if (!qn || !cn) return 0;
  if (qn === cn) return 1;
  const q = tokens(queryTitle);
  const c = tokens(candidateTitle);
  if (!q.length || !c.length) return 0;
  const cSet = new Set(c);
  const hit = q.filter((w) => cSet.has(w)).length;
  let sim = hit / Math.max(q.length, 1);
  // Slight penalty for candidates with lots of extra words
  if (c.length > q.length + 4) sim *= 0.85;
  if (qn.includes(cn) || cn.includes(qn)) sim = Math.max(sim, 0.9);
  return sim;
}

function artistSimilarity(queryArtist: string, candidateArtist: string): number {
  const q = tokens(queryArtist);
  const c = tokens(candidateArtist);
  if (!q.length || !c.length) return 0;
  const cSet = new Set(c);
  const hit = q.filter((w) => cSet.has(w)).length;
  if (hit === 0) return 0;
  return Math.max(hit / q.length, hit / c.length) * 0.9 + 0.1;
}

export type LyricsQuery = {
  title: string;
  artist: string;
  duration?: number;
  rawTitle?: string;
};

function scoreRecord(rec: LrclibRecord, q: LyricsQuery): number {
  let score = 0;
  const hasSynced = Boolean(rec.syncedLyrics && parseLrcLoose(rec.syncedLyrics));
  const hasPlain = Boolean(rec.plainLyrics && rec.plainLyrics.trim());
  if (!hasSynced && !hasPlain && !rec.instrumental) return -Infinity;

  score += titleSimilarity(q.title, rec.trackName) * 2.6;
  if (q.artist) score += artistSimilarity(q.artist, rec.artistName) * 1.4;
  score += hasSynced ? 1.15 : hasPlain ? 0.35 : 0;

  if (q.duration && rec.duration) {
    const diff = Math.abs(q.duration - rec.duration);
    if (diff <= 2) score += 1.3;
    else if (diff <= 5) score += 0.9;
    else if (diff <= 10) score += 0.45;
    else if (diff <= 20) score += 0;
    else if (diff <= 35) score -= 0.5;
    else score -= 1.4;
  }
  return score;
}

function parseLrcLoose(lrc: string): boolean {
  return /\[\d{1,3}:\d{1,2}/.test(lrc);
}

/** Strip common YouTube channel suffixes like "Artist - Topic" or "ArtistVEVO". */
function cleanArtist(raw: string): string {
  return raw
    .replace(/\s*-\s*topic\s*$/i, '')
    .replace(/vevo\s*$/i, '')
    .replace(/\s*(official|official artist channel|channel)\s*$/i, '')
    .trim();
}

function cleanRawTitle(raw: string): string {
  return raw
    .replace(/[\(\[]([^\)\]]*)[\)\]]/g, (match, inner: string) =>
      /(official|lyric|audio|video|visuali[sz]er|hd|hq|4k|remaster|mv|m\/v|colou?red|explicit|clean|performance|live)/i.test(
        inner,
      )
        ? ' '
        : match,
    )
    .replace(/\s*\|\s*.*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function lrclibSearch(params: Record<string, string>): Promise<LrclibRecord[]> {
  const url = `${LRCLIB}/search?${new URLSearchParams(params).toString()}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`LRCLIB responded with ${res.status}`);
  const data: unknown = await res.json();
  return Array.isArray(data) ? (data as LrclibRecord[]) : [];
}

/**
 * Find the best lyrics match for a track. Queries LRCLIB with a few increasingly
 * loose strategies and returns the highest-scoring candidate (preferring synced).
 */
/** Ask LRCLIB for an exact signature match first — this is the most reliable lookup. */
async function fetchExact(
  title: string,
  artist: string,
  duration: number | undefined,
  signal?: AbortSignal,
): Promise<LrclibRecord | null> {
  const attempts: Array<Record<string, string>> = [];
  if (duration && duration > 0) {
    attempts.push({
      track_name: title,
      artist_name: artist,
      duration: String(Math.round(duration)),
    });
  }
  attempts.push({ track_name: title, artist_name: artist });
  for (const params of attempts) {
    if (signal?.aborted) return null;
    try {
      const res = await fetch(`${LRCLIB}/get?${new URLSearchParams(params).toString()}`, {
        headers: { Accept: 'application/json' },
        signal,
      });
      if (!res.ok) continue;
      const data: unknown = await res.json();
      if (data && typeof data === 'object' && typeof (data as LrclibRecord).id === 'number') {
        return data as LrclibRecord;
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
    }
  }
  return null;
}

export async function fetchLyrics(q: LyricsQuery, signal?: AbortSignal): Promise<LyricsResult> {
  const queries: Array<Record<string, string>> = [];
  const title = q.title.trim();
  const rawArtist =
    q.artist.trim() && !/^unknown artist$/i.test(q.artist) ? q.artist.trim() : '';
  const artist = rawArtist ? cleanArtist(rawArtist) || rawArtist : '';

  // 1) Exact signature lookup (title + artist + duration) — best accuracy.
  if (title && artist) {
    const exact = await fetchExact(title, artist, q.duration, signal);
    if (exact) {
      const score = scoreRecord(exact, q);
      const result = recordToResult(exact);
      if (score >= 2.5 && result.status !== 'none') return result;
    }
  }

  // 2) Scored full-text search across a few increasingly loose queries.
  if (title && artist) queries.push({ track_name: title, artist_name: artist });
  if (title && artist) queries.push({ q: `${artist} ${title}` });
  if (title && artist && artist !== rawArtist) {
    queries.push({ track_name: title, artist_name: rawArtist });
    queries.push({ q: `${rawArtist} ${title}` });
  }
  if (q.rawTitle) {
    const cleaned = cleanRawTitle(q.rawTitle);
    if (cleaned && cleaned.toLowerCase() !== title.toLowerCase()) queries.push({ q: cleaned });
  }
  if (title && artist) queries.push({ q: title });
  if (title && !artist) queries.push({ q: title });

  const seen = new Map<number, LrclibRecord>();
  let best: { rec: LrclibRecord; score: number } | null = null;

  for (const params of queries) {
    if (signal?.aborted) break;
    let records: LrclibRecord[] = [];
    try {
      const res = await fetch(`${LRCLIB}/search?${new URLSearchParams(params).toString()}`, {
        headers: { Accept: 'application/json' },
        signal,
      });
      if (res.status === 404) records = [];
      else if (!res.ok) continue;
      else {
        const data: unknown = await res.json();
        records = Array.isArray(data) ? (data as LrclibRecord[]) : [];
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
      continue;
    }

    for (const rec of records) {
      if (seen.has(rec.id)) continue;
      seen.set(rec.id, rec);
      const score = scoreRecord(rec, q);
      if (!best || score > best.score) best = { rec, score };
    }

    // Good enough — stop early to keep things fast.
    if (best && best.score >= 4.5 && best.rec.syncedLyrics) break;
    if (best && best.score >= 5.2) break;
  }

  if (!best || best.score < 1.0) return { status: 'none' };
  return recordToResult(best.rec);
}

export async function searchLyricsCandidates(query: string, signal?: AbortSignal): Promise<LyricCandidate[]> {
  const q = query.trim();
  if (!q) return [];
  const records = await lrclibSearch({ q });
  void signal;
  return records
    .filter((r) => r.syncedLyrics || r.plainLyrics || r.instrumental)
    .slice(0, 25)
    .map((r) => ({
      id: r.id,
      trackName: r.trackName,
      artistName: r.artistName,
      albumName: r.albumName ?? '',
      duration: r.duration,
      hasSynced: Boolean(r.syncedLyrics && parseLrcLoose(r.syncedLyrics)),
      hasPlain: Boolean(r.plainLyrics && r.plainLyrics.trim()),
      instrumental: Boolean(r.instrumental),
    }));
}

/** Fetch a single record (used when the user picks a manual search result). */
export async function fetchLyricsById(id: number, signal?: AbortSignal): Promise<LyricsResult> {
  try {
    const res = await fetch(`${LRCLIB}/get/${id}`, {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (res.ok) {
      const rec = (await res.json()) as LrclibRecord;
      if (rec && typeof rec.id === 'number') return recordToResult(rec);
    }
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
  }
  // Fallback: search the whole catalogue and match the id.
  const records = await lrclibSearch({ q: String(id) });
  const rec = records.find((r) => r.id === id);
  return rec ? recordToResult(rec) : { status: 'none' };
}
