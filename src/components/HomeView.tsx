import { useEffect, useMemo, useState } from 'react';
import { Download, History, MicVocal, Play, WifiOff } from 'lucide-react';
import type { Track } from '../types';
import { searchYouTube, trackFromSearchResult } from '../lib/youtube';
import { cx } from '../lib/format';
import { Artwork } from './Artwork';
import { AlfSoundLogo, YouTubeIcon } from './Brand';

type Props = {
  recent: Track[];
  offline: boolean;
  offlineTracks: Track[];
  onPlayTrack: (track: Track, list?: Track[]) => void;
  onOpenSearch: (query: string) => void;
  onNavigate: (view: 'recent' | 'liked') => void;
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
  const [trending, setTrending] = useState<Track[]>([]);
  const [trendingLoading, setTrendingLoading] = useState(true);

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

  return (
    <div className="view home-view">
      <header className="topbar">
        <div className="topbar-title">
          <span className="eyebrow">AlfSound</span>
        </div>
        {offline && (
          <span className="offline-badge">
            <WifiOff size={14} /> Offline
          </span>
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
                <div className="shelf-title">
                  <Download size={22} />
                  <h2>Downloaded songs</h2>
                </div>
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
              <div className="hero-content hero-brand-content">
                <div className="hero-brand-lockup" aria-label="AlfSound">
                  <AlfSoundLogo size={164} />
                  <span>AlfSound</span>
                </div>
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
                <p className="muted-note">Trending is unavailable right now. Try again later.</p>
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
