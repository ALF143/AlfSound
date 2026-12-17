import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  ListPlus,
  Loader2,
  Play,
  Search,
  WifiOff,
  X,
} from 'lucide-react';
import type { SearchResult, Track } from '../types';
import { searchYouTube, trackFromSearchResult } from '../lib/youtube';
import { cx, formatTime, formatViews } from '../lib/format';
import { Artwork } from './Artwork';
import { YouTubeIcon } from './Brand';

type Props = {
  seed: { query: string; ts: number } | null;
  currentTrackId: string | null;
  isPlaying: boolean;
  offline: boolean;
  offlineTracks: Track[];
  offlineIds: Set<string>;
  downloading: Record<string, number>;
  onPlayTrack: (track: Track, list?: Track[]) => void;
  onAddToQueue: (track: Track) => void;
  onDownload: (track: Track) => void;
};

const SUGGESTIONS = [
  'lofi hip hop chill beats',
  'pop hits 2026',
  'opm tagalog songs',
  'kpop hits',
  'hip hop hits',
  'classic rock songs',
  'rnb love songs',
  'acoustic covers',
];

export function SearchView({
  seed,
  currentTrackId,
  isPlaying,
  offline,
  offlineTracks,
  offlineIds,
  downloading,
  onPlayTrack,
  onAddToQueue,
  onDownload,
}: Props) {
  const [query, setQuery] = useState(seed?.query ?? '');
  const [nonce, setNonce] = useState(0);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const lastSeedTs = useRef<number>(0);

  useEffect(() => {
    if (seed && seed.ts !== lastSeedTs.current) {
      lastSeedTs.current = seed.ts;
      setQuery(seed.query);
      setNonce((n) => n + 1);
    }
  }, [seed]);

  useEffect(() => {
    if (offline) {
      setResults([]);
      setError('');
      setLoading(false);
      return;
    }
    const q = query.trim();
    if (!q) {
      setResults([]);
      setError('');
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const timer = window.setTimeout(() => {
      searchYouTube(q, controller.signal)
        .then((items) => {
          setResults(items);
          setLoading(false);
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return;
          setResults([]);
          setLoading(false);
          setError(err instanceof Error ? err.message : 'Search failed. Please try again.');
        });
    }, 420);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, nonce, offline]);

  const tracks = useMemo(() => results.map(trackFromSearchResult), [results]);
  const trimmed = query.trim();

  const localMatches = useMemo(() => {
    if (!offline) return [];
    const q = query.trim().toLowerCase();
    if (!q) return offlineTracks;
    return offlineTracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        (t.rawTitle ?? '').toLowerCase().includes(q),
    );
  }, [offline, offlineTracks, query]);

  return (
    <div className="view search-view">
      <header className="topbar topbar-search">
        <div className="search-box">
          <Search size={20} />
          <input
            ref={inputRef}
            type="text"
            placeholder={offline ? 'Search your downloaded songs' : 'What do you want to listen to?'}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={offline ? 'Search downloaded songs' : 'Search YouTube'}
            autoFocus
            spellCheck={false}
          />
          {loading ? (
            <Loader2 size={18} className="spin muted-icon" />
          ) : (
            query && (
              <button
                className="icon-btn"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
              >
                <X size={18} />
              </button>
            )
          )}
        </div>
        {offline && (
          <span className="offline-badge">
            <WifiOff size={14} /> Offline
          </span>
        )}
      </header>

      <div className="search-scroll">
        {offline ? (
          <>
            <div className="notice notice-offline" role="status">
              <WifiOff size={20} />
              <div>
                <strong>You&apos;re offline</strong>
                <p>Showing your downloaded songs only. Reconnect to search all of YouTube.</p>
              </div>
            </div>

            {localMatches.length > 0 ? (
              <>
                <div className="section-label">
                  <h2>
                    {trimmed ? (
                      <>Downloaded matches for &ldquo;{trimmed}&rdquo;</>
                    ) : (
                      'All downloaded songs'
                    )}
                  </h2>
                  <span>
                    {localMatches.length} {localMatches.length === 1 ? 'song' : 'songs'}
                  </span>
                </div>
                <div className="result-list">
                  {localMatches.map((track) => {
                    const isCurrent = currentTrackId === track.id;
                    return (
                      <div
                        className={cx('result-row', isCurrent && 'is-current')}
                        key={track.id}
                      >
                        <button
                          className="result-main"
                          onClick={() => onPlayTrack(track, localMatches)}
                          title={`Play ${track.title}`}
                        >
                          <div className="result-thumb">
                            <Artwork
                              videoId={track.videoId}
                              alt={track.title}
                              localSrc={track.localThumbnail}
                            />
                            <span className="result-overlay">
                              {isCurrent && isPlaying ? (
                                <span className="playing-bars" aria-label="Now playing">
                                  <i />
                                  <i />
                                  <i />
                                </span>
                              ) : (
                                <Play size={20} fill="currentColor" />
                              )}
                            </span>
                            {track.duration ? (
                              <span className="result-duration">{formatTime(track.duration)}</span>
                            ) : null}
                          </div>
                          <div className="result-meta">
                            <span className="result-title">{track.title}</span>
                            <span className="result-sub">
                              {track.artist}
                              <span className="offline-tag">
                                <Download size={11} /> Offline
                              </span>
                            </span>
                          </div>
                        </button>
                        <button
                          className="icon-btn result-add"
                          onClick={() => onAddToQueue(track)}
                          aria-label={`Add ${track.title} to queue`}
                          title="Add to queue"
                        >
                          <ListPlus size={20} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="empty-state">
                <div className="empty-icon">
                  <WifiOff size={36} />
                </div>
                <h2>
                  {trimmed
                    ? `No downloaded songs match \u201c${trimmed}\u201d`
                    : 'No downloaded songs yet'}
                </h2>
                <p>
                  {trimmed
                    ? 'Only downloaded songs are available while offline. Try another search or reconnect to the internet.'
                    : 'Connect to the internet and tap the download button on any song to save it here.'}
                </p>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="chip-row">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  className={cx('chip', trimmed === s && 'is-active')}
                  onClick={() => {
                    setQuery(s);
                    setNonce((n) => n + 1);
                  }}
                >
                  {s}
                </button>
              ))}
            </div>

            {error && (
              <div className="notice notice-error" role="alert">
                <AlertCircle size={20} />
                <div>
                  <strong>Search isn&apos;t available right now.</strong>
                  <p>{error}</p>
                </div>
              </div>
            )}

            {!trimmed && !error && (
              <div className="empty-state">
                <div className="empty-icon">
                  <YouTubeIcon size={40} />
                </div>
                <h2>Search YouTube music</h2>
                <p>
                  Find a song, artist or vibe above. Click any result to play its audio with
                  real-time synced lyrics. Tap the download icon to save it for offline listening.
                </p>
              </div>
            )}

            {trimmed && loading && results.length === 0 && (
              <div className="result-list" aria-busy="true">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div className="result-row" key={i}>
                    <div className="result-thumb skeleton" />
                    <div className="result-meta">
                      <div
                        className="skeleton skeleton-line"
                        style={{ width: `${45 + ((i * 13) % 30)}%` }}
                      />
                      <div className="skeleton skeleton-line" style={{ width: '25%', height: 12 }} />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {trimmed && !loading && !error && results.length === 0 && (
              <div className="empty-state">
                <div className="empty-icon">
                  <Search size={36} />
                </div>
                <h2>No results for &ldquo;{trimmed}&rdquo;</h2>
                <p>Try different keywords, or check the spelling.</p>
              </div>
            )}

            {results.length > 0 && (
              <>
                <div className="section-label">
                  <h2>Results for &ldquo;{trimmed}&rdquo;</h2>
                  <span>{results.length} videos</span>
                </div>
                <div className="result-list">
                  {results.map((r, i) => {
                    const track = tracks[i];
                    const isCurrent = currentTrackId === track.id;
                    const isDownloaded = offlineIds.has(track.id);
                    const progress = downloading[track.id];
                    const isDownloading = progress !== undefined;
                    return (
                      <div
                        className={cx('result-row', isCurrent && 'is-current')}
                        key={r.videoId}
                      >
                        <button
                          className="result-main"
                          onClick={() => onPlayTrack(track, tracks)}
                          title={`Play ${r.title}`}
                        >
                          <div className="result-thumb">
                            <Artwork
                              videoId={r.videoId}
                              alt={r.title}
                              localSrc={track.localThumbnail}
                            />
                            <span className="result-overlay">
                              {isCurrent && isPlaying ? (
                                <span className="playing-bars" aria-label="Now playing">
                                  <i />
                                  <i />
                                  <i />
                                </span>
                              ) : (
                                <Play size={20} fill="currentColor" />
                              )}
                            </span>
                            {r.durationText && (
                              <span className="result-duration">{r.durationText}</span>
                            )}
                          </div>
                          <div className="result-meta">
                            <span className="result-title">{r.title}</span>
                            <span className="result-sub">
                              {r.author}
                              {r.views ? ` \u00b7 ${formatViews(r.views)}` : ''}
                              {r.published ? ` \u00b7 ${r.published}` : ''}
                            </span>
                          </div>
                        </button>
                        <button
                          className={cx(
                            'icon-btn result-add download-btn',
                            isDownloaded && 'is-downloaded',
                          )}
                          onClick={() =>
                            onDownload(track)
                          }
                          disabled={isDownloading || isDownloaded}
                          aria-label={
                            isDownloaded
                              ? `${r.title} is downloaded`
                              : `Download ${r.title} for offline`
                          }
                          title={
                            isDownloading
                              ? `Downloading\u2026 ${Math.round(progress * 100)}%`
                              : isDownloaded
                                ? 'Downloaded'
                                : 'Download for offline'
                          }
                        >
                          {isDownloading ? (
                            <Loader2 size={20} className="spin" />
                          ) : isDownloaded ? (
                            <Check size={20} />
                          ) : (
                            <Download size={20} />
                          )}
                        </button>
                        <button
                          className="icon-btn result-add"
                          onClick={() => onAddToQueue(track)}
                          aria-label={`Add ${r.title} to queue`}
                          title="Add to queue"
                        >
                          <ListPlus size={20} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {trimmed && results.length === 0 && !loading && !error && (
              <p className="muted-note">
                Tip: try including the artist name for better matches.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
