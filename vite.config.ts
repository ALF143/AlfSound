import { defineConfig, type Plugin, type Connect } from 'vite';
import react from '@vitejs/plugin-react';
import type { ServerResponse } from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { Ytdl, chooseFormat, Quality } from '@distube/ytdl-core';

/**
 * YouTube search endpoint used by the Search tab.
 *
 * YouTube's public search page is fetched server-side (the browser cannot call it
 * directly because of CORS) and the initial data JSON is reduced to a small list
 * of results. This avoids needing a YouTube Data API key.
 */

type YTSearchItem = {
  videoId: string;
  title: string;
  author: string;
  duration: number | null;
  durationText: string | null;
  thumbnail: string;
  views: string | null;
  published: string | null;
  live: boolean;
};

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function extractJsonAfter(html: string, marker: string): unknown | null {
  const markerIdx = html.indexOf(marker);
  if (markerIdx < 0) return null;
  const start = html.indexOf('{', markerIdx + marker.length - 1);
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function parseDurationText(text: string | undefined | null): number | null {
  if (!text) return null;
  const parts = text.split(':').map((p) => parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n))) return null;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

function collectVideos(root: unknown, out: YTSearchItem[]): void {
  if (!root || typeof root !== 'object') return;
  if (Array.isArray(root)) {
    for (const item of root) collectVideos(item, out);
    return;
  }
  const obj = root as Record<string, unknown>;
  const vr = obj.videoRenderer as Record<string, any> | undefined;
  if (vr && typeof vr.videoId === 'string') {
    const title: string =
      vr.title?.runs?.map((r: any) => r.text).join('') ?? vr.title?.simpleText ?? '';
    const author: string =
      vr.ownerText?.runs?.[0]?.text ?? vr.longBylineText?.runs?.[0]?.text ?? '';
    const thumbs: Array<{ url: string }> = vr.thumbnail?.thumbnails ?? [];
    const thumb = thumbs.length ? thumbs[thumbs.length - 1].url : '';
    const live = Boolean(
      vr.badges?.some(
        (b: any) => b?.metadataBadgeRenderer?.style === 'BADGE_STYLE_TYPE_LIVE_NOW',
      ),
    );
    if (title && !live) {
      out.push({
        videoId: vr.videoId,
        title,
        author,
        duration: parseDurationText(vr.lengthText?.simpleText),
        durationText: vr.lengthText?.simpleText ?? null,
        thumbnail: thumb || `https://i.ytimg.com/vi/${vr.videoId}/mqdefault.jpg`,
        views: vr.viewCountText?.simpleText ?? null,
        published: vr.publishedTimeText?.simpleText ?? null,
        live,
      });
    }
  }
  for (const key of Object.keys(obj)) {
    if (key === 'videoRenderer') continue;
    collectVideos(obj[key], out);
  }
}

async function searchYouTube(q: string, limit: number): Promise<YTSearchItem[]> {
  // sp=EgIQAQ%3D%3D restricts the search to videos.
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    q,
  )}&sp=EgIQAQ%3D%3D&hl=en&gl=US`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': UA,
      'Accept-Language': 'en-US,en;q=0.9',
      Accept: 'text/html,application/xhtml+xml',
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`YouTube responded with ${res.status}`);
  const html = await res.text();
  const data = extractJsonAfter(html, 'ytInitialData = ') ?? extractJsonAfter(html, 'ytInitialData=');
  if (!data) throw new Error('Could not parse YouTube search results');
  const items: YTSearchItem[] = [];
  collectVideos(data, items);
  const seen = new Set<string>();
  const unique = items.filter((it) => {
    if (seen.has(it.videoId)) return false;
    seen.add(it.videoId);
    return true;
  });
  return unique.slice(0, limit);
}

function searchMiddleware(): Connect.NextHandleFunction {
  return async (req, res, next) => {
    if (!req.url || !req.url.startsWith('/api/search')) return next();
    const send = (status: number, body: unknown) => {
      const r = res as ServerResponse;
      r.statusCode = status;
      r.setHeader('Content-Type', 'application/json; charset=utf-8');
      r.setHeader('Cache-Control', status === 200 ? 'public, max-age=300' : 'no-store');
      r.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      const q = (url.searchParams.get('q') ?? '').trim();
      const limit = Math.min(30, Math.max(1, parseInt(url.searchParams.get('limit') ?? '20', 10) || 20));
      if (!q) return send(200, { items: [] });
      const items = await searchYouTube(q, limit);
      send(200, { items });
    } catch (err) {
      send(502, { error: err instanceof Error ? err.message : 'Search failed', items: [] });
    }
  };
}

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
let ytdlClient: Ytdl | null = null;

/**
 * Server-side audio download endpoint used by the "download for offline" feature.
 * It resolves a direct audio-only stream for a YouTube video and pipes the bytes
 * back to the browser, which stores the finished file in IndexedDB.
 */
function audioDownloadMiddleware(): Connect.NextHandleFunction {
  return async (req, res, next) => {
    if (!req.url || !req.url.startsWith('/api/audio')) return next();
    const r = res as ServerResponse;
    const sendError = (status: number, error: string, detail?: string) => {
      if (r.headersSent) {
        r.destroy();
        return;
      }
      r.statusCode = status;
      r.setHeader('Content-Type', 'application/json; charset=utf-8');
      r.setHeader('Cache-Control', 'no-store');
      r.end(JSON.stringify({ error, ...(detail ? { detail } : {}) }));
    };

    try {
      const url = new URL(req.url, 'http://localhost');
      const id = (url.searchParams.get('id') ?? '').trim();
      if (!VIDEO_ID_RE.test(id)) {
        sendError(400, 'Invalid YouTube video id.');
        return;
      }

      ytdlClient ??= new Ytdl();
      const controller = new AbortController();
      r.on('close', () => {
        if (!r.writableEnded) controller.abort();
      });

      const info = await ytdlClient.getInfo(id, { signal: controller.signal });
      const format = chooseFormat(info.formats, {
        filter: [
          { hasAudio: true, hasVideo: false, container: 'mp4' },
          { hasAudio: true, hasVideo: false },
        ],
        quality: Quality.HighestAudio,
      });

      // Support HTTP Range requests so the audio element can stream and seek online
      // (and be processed by the Web Audio vocal remover).
      const total = format.contentLength ? Number(format.contentLength) : undefined;
      let start: number | undefined;
      let end: number | undefined;
      let partial = false;
      const rangeHeader = req.headers.range;
      if (rangeHeader && total && Number.isFinite(total) && total > 0) {
        const m = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
        if (m && (m[1] || m[2])) {
          if (m[1] === '') {
            const suffix = parseInt(m[2], 10);
            start = Math.max(0, total - suffix);
            end = total - 1;
          } else {
            start = parseInt(m[1], 10);
            end = m[2] ? Math.min(parseInt(m[2], 10), total - 1) : total - 1;
          }
          if (
            !Number.isFinite(start) ||
            !Number.isFinite(end) ||
            start === undefined ||
            end === undefined ||
            start > end ||
            start >= total
          ) {
            r.statusCode = 416;
            r.setHeader('Content-Range', `bytes */${total}`);
            r.end();
            return;
          }
          partial = true;
        }
      }

      const stream = ytdlClient.download(info, {
        format,
        signal: controller.signal,
        ...(partial && start !== undefined && end !== undefined
          ? { range: { start, end } }
          : {}),
      });

      r.statusCode = partial ? 206 : 200;
      r.setHeader('Content-Type', format.mimeType || 'audio/mp4');
      r.setHeader('Cache-Control', 'no-store');
      r.setHeader('Accept-Ranges', 'bytes');
      if (total) {
        r.setHeader(
          'Content-Length',
          String(partial && start !== undefined && end !== undefined ? end - start + 1 : total),
        );
      }
      if (partial) r.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      if (req.method === 'HEAD') {
        stream.destroy();
        r.end();
        return;
      }

      stream.on('error', (err: unknown) => {
        if (!r.headersSent) {
          sendError(
            502,
            'Could not download this song. It may be unavailable, age-restricted or region-locked.',
            err instanceof Error ? err.message : undefined,
          );
        } else {
          r.destroy();
        }
      });
      r.on('close', () => {
        stream.destroy();
      });
      stream.pipe(r);
    } catch (err) {
      sendError(
        502,
        'Could not download this song. It may be unavailable, age-restricted or region-locked.',
        err instanceof Error ? err.message : undefined,
      );
    }
  };
}

/** Same-origin thumbnail proxy so covers can be inlined into offline storage. */
function thumbnailMiddleware(): Connect.NextHandleFunction {
  return async (req, res, next) => {
    if (!req.url || !req.url.startsWith('/api/thumb')) return next();
    const r = res as ServerResponse;
    try {
      const url = new URL(req.url, 'http://localhost');
      const id = (url.searchParams.get('id') ?? '').trim();
      if (!VIDEO_ID_RE.test(id)) {
        r.statusCode = 400;
        r.end();
        return;
      }
      const upstream = await fetch(`https://i.ytimg.com/vi/${id}/mqdefault.jpg`, {
        signal: AbortSignal.timeout(10000),
      });
      if (!upstream.ok) {
        r.statusCode = 404;
        r.end();
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      r.statusCode = 200;
      r.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
      r.setHeader('Cache-Control', 'public, max-age=86400');
      r.end(buf);
    } catch {
      r.statusCode = 502;
      r.end();
    }
  };
}

function youtubeSearchPlugin(): Plugin {
  return {
    name: 'youtube-search-proxy',
    configureServer(server) {
      server.middlewares.use(searchMiddleware());
      server.middlewares.use(audioDownloadMiddleware());
      server.middlewares.use(thumbnailMiddleware());
    },
    configurePreviewServer(server) {
      server.middlewares.use(searchMiddleware());
      server.middlewares.use(audioDownloadMiddleware());
      server.middlewares.use(thumbnailMiddleware());
    },
  };
}

function buildServiceWorker(precache: string[], cacheName: string): string {
  return `const CACHE = ${JSON.stringify(cacheName)};
const PRECACHE = ${JSON.stringify(precache)};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      Promise.allSettled(PRECACHE.map((url) => cache.add(url)))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key.startsWith('alfsound-') && key !== CACHE).map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put('/index.html', copy));
          return res;
        })
        .catch(async () => {
          return (await caches.match('/index.html')) || (await caches.match('/')) || Response.error();
        })
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req)
        .then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match('/index.html').then((fallback) => fallback || Response.error()));
    })
  );
});
`;
}

const DEV_SERVICE_WORKER = `const CACHE = 'alfsound-dev-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key.startsWith('alfsound-') && key !== CACHE).map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put('/index.html', copy));
          return res;
        })
        .catch(async () => (await caches.match('/index.html')) || (await caches.match('/')) || Response.error())
    );
    return;
  }

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || Response.error()))
  );
});
`;

async function collectFiles(dir: string, prefix = ''): Promise<string[]> {
  const out: string[] = [];
  const entries = await fs.readdir(path.join(dir, prefix), { withFileTypes: true });
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...(await collectFiles(dir, rel)));
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

/**
 * Generates a service worker for production builds (precaching the built app shell)
 * and serves a lightweight runtime-caching worker during development.
 */
function offlineServiceWorkerPlugin(): Plugin {
  let isBuild = false;
  let outDir = 'dist';
  return {
    name: 'alfsound-offline-sw',
    configResolved(config) {
      isBuild = config.command === 'build';
      outDir = path.resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url || !req.url.startsWith('/sw.js')) return next();
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(DEV_SERVICE_WORKER);
      });
    },
    async closeBundle() {
      if (!isBuild) return;
      try {
        const files = await collectFiles(outDir);
        const precache = [
          '/',
          ...files
            .filter((f) => f !== 'sw.js' && !f.endsWith('.map'))
            .map((f) => `/${f}`),
        ];
        const unique = Array.from(new Set(precache));
        const cacheName = `alfsound-shell-${Date.now().toString(36)}`;
        await fs.writeFile(path.join(outDir, 'sw.js'), buildServiceWorker(unique, cacheName), 'utf8');
      } catch {
        // Never fail the build because of the optional service worker.
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), youtubeSearchPlugin(), offlineServiceWorkerPlugin()],
  server: { port: 5173 },
  preview: { port: 4173 },
});
