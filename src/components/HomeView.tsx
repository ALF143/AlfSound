import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, History, Link2, Loader2, MicVocal, Play, WifiOff } from 'lucide-react';
import type { Track } from '../types';
import {
  fetchOEmbed,
  parseYouTubeId,
  searchYouTube,
  trackFromSearchResult,
  trackFromVideo,
} from '../lib/youtube';
import { cx } from '../lib/format';
import { Artwork } from './Artwork';
import { YouTubeIcon } from './Brand';

type Props = {
  recent: Track[];
  offline: boolean;
  offlineTracks: Track[];
  onPlayTrack: (track: Track, list?: Track[]) => void;
  onOpenSearch: (query: string) => void;
  onNavigate: (view: 'recent' | 'liked' | 'downloads') => void;
};

const CATEGORIES: Array<{ label: string; query: string; color: string }> = [
  { label: 'Lofi & Chill', query: 'lofi hip hop chill beats', color: '#6b4bb8' },
  { label: 'Pop Hits', query: 'pop hits 2026 playlist', color: '#d13a5e' },
  { label: 'OPM', query: 'opm tagalog songs playlist', color: '#1e7a5a' },
  { label: 'K-Pop', query: 'kpop hits playlist', color: '#b8397a' },
  { label: 'Hip-Hop', query: 'hip hop hits playlist', color: '#b0621f' },
  { label: 'Rock Classics', query: 'classic rock songs playlist', color: '#a13a3a' },
  { label: 'Acoustic', query: 'acoustic covers playlist', color: '#166f74' },
  { label: 'Workout', query: 'workout music mix', color: '#2d46b9' },
  { label: 'Love Songs', query: 'love songs playlist', color: '#8c2f5c' },
  { label: 'Throwback', query: '2000s throwback hits', color: '#c2571a' },
];

function TrackCard({
  track,
  isCurrent,
  isPlaying,
  onPlay,
}: {
  track: Track;
  isCurrent: boolean;
  isPlaying: boolean;
  onPlay: () => void;
}) {
  return (
    <button
      className={cx('track-card', isCurrent && 'is-current')}
      onClick={onPlay}
      title={`Play ${track.title}`}
    >
      <div className="track-card-art">
        <Artwork videoId={track.videoId} alt={track.title} localSrc={track.localThumbnail} />
        <span className="track-card-play">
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
      </div>
      <span className="track-card-title">{track.title}</span>
      <span className="track-card-artist">{track.artist}</span>
    </button>
  );
}

export function HomeView({
  recent,
  offline,
  offlineTracks,
  onPlayTrack,
  onOpenSearch,
  onNavigate,
}: Props) {
  const [link, setLink] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [trending, setTrending] = useState<Track[]>([]);
  const [trendingLoading, setTrendingLoading] = useState(true);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (offline) {
      setTrending([]);
      setTrendingLoading(false);
      return;
    }
    let cancelled = false;
    setTrendingLoading(true);
    searchYouTube('top songs music video')
      .then((items) => {
        if (cancelled) return;
        const seen = new Set<string>();
        const tracks = items
          .filter((r) => (r.duration ?? 0) >= 60)
          .map(trackFromSearchResult)
          .filter((t) => (seen.has(t.videoId) ? false : (seen.add(t.videoId), true)))
          .slice(0, 12);
        setTrending(tracks);
      })
      .catch(() => {
        if (!cancelled) setTrending([]);
      })
      .finally(() => {
        if (!cancelled) setTrendingLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [offline]);

  const recentTracks = useMemo(() => recent.slice(0, 10), [recent]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    const id = parseYouTubeId(link);
    if (!id) {
      setError(
        'That doesn\u2019t look like a YouTube link. Try youtube.com/watch?v=\u2026, youtu.be/\u2026 or a YouTube Shorts link.',
      );
      return;
    }
    setError('');
    setLoading(true);
    try {
      const oembed = await fetchOEmbed(id);
      const track = trackFromVideo(id, oembed);
      onPlayTrack(track, [track]);
      setLink('');
    } catch {
      const track = trackFromVideo(id, null);
      onPlayTrack(track, [track]);
      setLink('');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="view home-view">
      <header className="topbar">
        <div className="topbar-title">
          <span className="eyebrow">AlfSound</span>
        </div>
        {offline ? (
          <span className="offline-badge">
            <WifiOff size={14} /> Offline
          </span>
        ) : (
          <button className="btn-ghost btn-small" onClick={() => inputRef.current?.focus()}>
            <Link2 size={16} />
            Paste link
          </button>
        )}
      </header>

      <div className="home-scroll">
        {offline ? (
          <>
            <div className="notice notice-offline" role="status">
              <WifiOff size={20} />
              <div>
                <strong>You&apos;re offline</strong>
                <p>
                  Showing your downloaded songs only. Reconnect to search, stream and download from
                  YouTube.
                </p>
              </div>
            </div>

            <section className="shelf">
              <div className="shelf-head">
                <button className="shelf-title" onClick={() => onNavigate('downloads')}>
                  <Download size={22} />
                  <h2>Downloaded songs</h2>
                </button>
                {offlineTracks.length > 0 && (
                  <button className="shelf-more" onClick={() => onNavigate('downloads')}>
                    Show all
                  </button>
                )}
              </div>
              {offlineTracks.length > 0 ? (
                <div className="card-row">
                  {offlineTracks.map((t) => (
                    <TrackCard
                      key={t.id}
                      track={t}
                      isCurrent={false}
                      isPlaying={false}
                      onPlay={() => onPlayTrack(t, offlineTracks)}
                    />
                  ))}
                </div>
              ) : (
                <div className="empty-state">
                  <div className="empty-icon">
                    <WifiOff size={36} />
                  </div>
                  <h2>No downloaded songs yet</h2>
                  <p>
                    You are offline and nothing is saved on this device. Connect to the internet,
                    download a few songs, and they will appear here with no signal.
                  </p>
                </div>
              )}
            </section>
          </>
        ) : (
          <>
            <section className="hero">
              <div className="hero-glow" aria-hidden="true" />
              <div className="hero-content">
                <span className="hero-badge">
                  <MicVocal size={15} /> Live synced lyrics
                </span>
                <h1>
                  Paste a YouTube link.
                  <br />
                  Press play. Sing along.
                </h1>
                <p className="hero-sub">
                  Stream the audio from any YouTube video inside an AlfSound player, with real-time
                  lyrics that follow every line. Download songs to keep listening offline.
                </p>
                <form className="link-form" onSubmit={handleSubmit}>
                  <div className={cx('link-input-wrap', error && 'has-error')}>
                    <YouTubeIcon size={22} />
                    <input
                      ref={inputRef}
                      type="text"
                      inputMode="url"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="https://www.youtube.com/watch?v=..."
                      value={link}
                      onChange={(e) => {
                        setLink(e.target.value);
                        if (error) setError('');
                      }}
                      aria-label="YouTube link"
                      aria-invalid={Boolean(error)}
                    />
                  </div>
                  <button className="btn-primary" type="submit" disabled={loading || !link.trim()}>
                    {loading ? (
                      <Loader2 size={18} className="spin" />
                    ) : (
                      <Play size={18} fill="currentColor" />
                    )}
                    {loading ? 'Loading\u2026' : 'Play'}
                  </button>
                </form>
                {error && (
                  <p className="form-error" role="alert">
                    {error}
                  </p>
                )}
                <p className="hero-hint">
                  Works with youtube.com/watch, youtu.be, Shorts and music.youtube.com links.
                </p>
              </div>
            </section>

            {recentTracks.length > 0 && (
              <section className="shelf">
                <div className="shelf-head">
                  <button className="shelf-title" onClick={() => onNavigate('recent')}>
                    <History size={22} />
                    <h2>Recently played</h2>
                  </button>
                  <button className="shelf-more" onClick={() => onNavigate('recent')}>
                    Show all
                  </button>
                </div>
                <div className="card-row">
                  {recentTracks.map((t) => (
                    <TrackCard
                      key={t.id}
                      track={t}
                      isCurrent={false}
                      isPlaying={false}
                      onPlay={() => onPlayTrack(t, recentTracks)}
                    />
                  ))}
                </div>
              </section>
            )}

            <section className="shelf">
              <div className="shelf-head">
                <div className="shelf-title">
                  <YouTubeIcon size={20} />
                  <h2>Trending on YouTube</h2>
                </div>
              </div>
              {trendingLoading ? (
                <div className="card-row">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div className="track-card skeleton-card" key={i}>
                      <div className="track-card-art skeleton" />
                      <div className="skeleton skeleton-line" style={{ width: '80%' }} />
                      <div className="skeleton skeleton-line" style={{ width: '50%' }} />
                    </div>
                  ))}
                </div>
              ) : trending.length > 0 ? (
                <div className="card-row">
                  {trending.map((t) => (
                    <TrackCard
                      key={t.id}
                      track={t}
                      isCurrent={false}
                      isPlaying={false}
                      onPlay={() => onPlayTrack(t, trending)}
                    />
                  ))}
                </div>
              ) : (
                <p className="muted-note">
                  Trending needs the local search endpoint. Start the app with{' '}
                  <code>npm run dev</code> and paste a link above — playback and lyrics work
                  regardless.
                </p>
              )}
            </section>

            <section className="shelf">
              <div className="shelf-head">
                <div className="shelf-title">
                  <h2>Browse all</h2>
                </div>
              </div>
              <div className="browse-grid">
                {CATEGORIES.map((c) => (
                  <button
                    key={c.label}
                    className="browse-card"
                    style={{ backgroundColor: c.color }}
                    onClick={() => onOpenSearch(c.query)}
                  >
                    <span>{c.label}</span>
                    <span className="browse-card-art" aria-hidden="true">
                      <MicVocal size={34} />
                    </span>
                  </button>
                ))}
              </div>
            </section>

            <footer className="view-footer">
              <p>
                Audio is streamed through the official YouTube embed. Synced lyrics are provided by{' '}
                <a href="https://lrclib.net" target="_blank" rel="noreferrer">
                  LRCLIB
                </a>
                . Downloaded songs are stored only on this device. This is a personal demo project,
                not affiliated with YouTube or any music service.
              </p>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
