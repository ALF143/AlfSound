import {
  Check,
  Download,
  Heart,
  History,
  ListMusic,
  ListPlus,
  Loader2,
  Play,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { Track } from '../types';
import { cx, formatTime } from '../lib/format';
import { Artwork } from './Artwork';

type Kind = 'liked' | 'recent' | 'queue' | 'downloads';

type Props = {
  kind: Kind;
  tracks: Track[];
  currentTrackId: string | null;
  isPlaying: boolean;
  likedIds: Set<string>;
  offlineIds: Set<string>;
  downloading: Record<string, number>;
  offline: boolean;
  onPlayTrack: (track: Track, list?: Track[]) => void;
  onPlayList: (list: Track[], index: number) => void;
  onAddToQueue: (track: Track) => void;
  onToggleLike: (track: Track) => void;
  onDownload: (track: Track) => void;
  onRemoveDownload: (track: Track) => void;
  onRemoveFromQueue: (index: number, track: Track) => void;
  onGoHome: () => void;
  onGoSearch: () => void;
};

const HEAD: Record<Kind, { title: string; cls: string; blurb: string }> = {
  liked: { title: 'Liked Songs', cls: 'hero-liked', blurb: 'Every song you hearted, in one place.' },
  recent: {
    title: 'Recently Played',
    cls: 'hero-recent',
    blurb: 'Pick up where you left off.',
  },
  queue: { title: 'Queue', cls: 'hero-queue', blurb: 'Up next in your listening session.' },
  downloads: {
    title: 'Downloads',
    cls: 'hero-downloads',
    blurb: 'Saved on this device — ready to play with no signal.',
  },
};

function HeadIcon({ kind, size = 64 }: { kind: Kind; size?: number }) {
  if (kind === 'liked') return <Heart size={size} fill="currentColor" />;
  if (kind === 'recent') return <History size={size} />;
  if (kind === 'downloads') return <Download size={size} />;
  return <ListMusic size={size} />;
}

export function TrackListView({
  kind,
  tracks,
  currentTrackId,
  isPlaying,
  likedIds,
  offlineIds,
  downloading,
  offline,
  onPlayTrack,
  onPlayList,
  onAddToQueue,
  onToggleLike,
  onDownload,
  onRemoveDownload,
  onRemoveFromQueue,
  onGoHome,
  onGoSearch,
}: Props) {
  const head = HEAD[kind];
  const totalSeconds = tracks.reduce((acc, t) => acc + (t.duration ?? 0), 0);

  return (
    <div className="view list-view">
      <div className={cx('list-hero', head.cls)}>
        <div className="list-hero-art">
          <HeadIcon kind={kind} />
        </div>
        <div className="list-hero-text">
          <span className="eyebrow">{kind === 'downloads' ? 'Offline' : 'Collection'}</span>
          <h1>{head.title}</h1>
          <p>
            {head.blurb}{' '}
            <span className="list-meta">
              {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'}
              {totalSeconds > 0 ? ` \u00b7 ${formatTime(totalSeconds)}` : ''}
            </span>
          </p>
        </div>
      </div>

      <div className="list-scroll">
        {tracks.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">
              <HeadIcon kind={kind} size={36} />
            </div>
            {kind === 'liked' && (
              <>
                <h2>{offline ? 'No downloaded liked songs' : 'No liked songs yet'}</h2>
                <p>
                  {offline
                    ? 'You are offline, so only downloaded songs are shown. Reconnect to see all your liked songs.'
                    : 'Tap the heart on any track — in the player bar or the Now Playing panel — to save it here.'}
                </p>
                <div className="empty-actions">
                  <button className="btn-primary" onClick={onGoHome}>
                    <Play size={16} fill="currentColor" /> Find music
                  </button>
                  {!offline && (
                    <button className="btn-secondary" onClick={onGoSearch}>
                      <Search size={16} /> Search YouTube
                    </button>
                  )}
                </div>
              </>
            )}
            {kind === 'recent' && (
              <>
                <h2>{offline ? 'No downloaded recent tracks' : 'Nothing played yet'}</h2>
                <p>
                  {offline
                    ? 'You are offline, so only downloaded songs are shown. Reconnect to see your full history.'
                    : 'Once you start listening, your last tracks show up here for quick replay.'}
                </p>
                <div className="empty-actions">
                  <button className="btn-primary" onClick={onGoHome}>
                    <Play size={16} fill="currentColor" /> Play something
                  </button>
                </div>
              </>
            )}
            {kind === 'queue' && (
              <>
                <h2>{offline ? 'No downloaded songs in the queue' : 'Your queue is empty'}</h2>
                <p>
                  {offline
                    ? 'You are offline, so only downloaded songs are shown. Add downloaded songs from your Downloads.'
                    : 'Play a song or use the \u201cadd to queue\u201d button on search results.'}
                </p>
                <div className="empty-actions">
                  <button className="btn-primary" onClick={onGoHome}>
                    <Play size={16} fill="currentColor" /> Go to Home
                  </button>
                  {!offline && (
                    <button className="btn-secondary" onClick={onGoSearch}>
                      <Search size={16} /> Search YouTube
                    </button>
                  )}
                </div>
              </>
            )}
            {kind === 'downloads' && (
              <>
                <h2>No downloads yet</h2>
                <p>
                  Tap the download icon on any song — in Search, your library or the player bar — to
                  save it on this device for offline listening.
                </p>
                <div className="empty-actions">
                  <button className="btn-primary" onClick={onGoHome}>
                    <Play size={16} fill="currentColor" /> Find music
                  </button>
                  <button className="btn-secondary" onClick={onGoSearch}>
                    <Search size={16} /> Search YouTube
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          <>
            <div className="list-toolbar">
              <button
                className="play-fab"
                onClick={() =>
                  onPlayList(
                    tracks,
                    kind === 'queue'
                      ? Math.max(0, tracks.findIndex((t) => t.id === currentTrackId))
                      : 0,
                  )
                }
                aria-label={`Play all ${head.title}`}
                title="Play"
              >
                <Play size={24} fill="currentColor" />
              </button>
              <span className="list-toolbar-hint">
                {kind === 'queue' ? 'Playing from the top of your queue' : 'Play all'}
              </span>
            </div>

            <div className="track-table" role="table" aria-label={head.title}>
              <div className="track-head" role="row">
                <span className="col-index">#</span>
                <span className="col-title">Title</span>
                <span className="col-duration">Duration</span>
                <span className="col-actions" />
              </div>
              {tracks.map((t, i) => {
                const isCurrent = currentTrackId === t.id;
                const liked = likedIds.has(t.id);
                const isDownloaded = offlineIds.has(t.id);
                const progress = downloading[t.id];
                const isDownloading = progress !== undefined;
                return (
                  <div
                    className={cx('track-row', isCurrent && 'is-current')}
                    role="row"
                    key={`${t.id}-${i}`}
                  >
                    <button
                      className="track-row-main"
                      onClick={() =>
                        kind === 'queue' ? onPlayList(tracks, i) : onPlayTrack(t, tracks)
                      }
                      title={`Play ${t.title}`}
                    >
                      <span className="col-index">
                        {isCurrent && isPlaying ? (
                          <span className="playing-bars" aria-label="Now playing">
                            <i />
                            <i />
                            <i />
                          </span>
                        ) : (
                          <>
                            <span className="row-num">{i + 1}</span>
                            <Play size={16} fill="currentColor" className="row-play" />
                          </>
                        )}
                      </span>
                      <span className="col-title">
                        <span className="row-art">
                          <Artwork videoId={t.videoId} alt={t.title} localSrc={t.localThumbnail} />
                        </span>
                        <span className="row-titles">
                          <span className="row-title">{t.title}</span>
                          <span className="row-artist">
                            {t.artist}
                            {isDownloaded && (
                              <span className="offline-tag" title="Available offline">
                                <Download size={11} /> Offline
                              </span>
                            )}
                          </span>
                        </span>
                      </span>
                      <span className="col-duration">
                        {t.duration ? formatTime(t.duration) : '\u2013'}
                      </span>
                    </button>
                    <span className="col-actions">
                      {kind !== 'queue' && (
                        <button
                          className={cx('icon-btn like-btn', liked && 'is-liked')}
                          onClick={() => onToggleLike(t)}
                          aria-label={
                            liked ? `Remove ${t.title} from Liked Songs` : `Like ${t.title}`
                          }
                          aria-pressed={liked}
                          title={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                        >
                          <Heart size={17} fill={liked ? 'currentColor' : 'none'} />
                        </button>
                      )}
                      {kind !== 'queue' && (
                        <button
                          className="icon-btn"
                          onClick={() => onAddToQueue(t)}
                          aria-label={`Add ${t.title} to queue`}
                          title="Add to queue"
                        >
                          <ListPlus size={18} />
                        </button>
                      )}
                      {kind !== 'queue' && kind !== 'downloads' && (
                        <button
                          className={cx(
                            'icon-btn download-btn',
                            isDownloaded && 'is-downloaded',
                          )}
                          onClick={() =>
                            isDownloaded ? onRemoveDownload(t) : onDownload(t)
                          }
                          disabled={isDownloading}
                          aria-label={
                            isDownloaded
                              ? `Remove ${t.title} download`
                              : `Download ${t.title} for offline`
                          }
                          title={
                            isDownloading
                              ? `Downloading\u2026 ${Math.round(progress * 100)}%`
                              : isDownloaded
                                ? 'Downloaded — click to remove'
                                : offline
                                  ? 'Go online to download'
                                  : 'Download for offline'
                          }
                        >
                          {isDownloading ? (
                            <Loader2 size={17} className="spin" />
                          ) : isDownloaded ? (
                            <Check size={17} />
                          ) : (
                            <Download size={17} />
                          )}
                        </button>
                      )}
                      {kind === 'downloads' && (
                        <button
                          className="icon-btn danger-hover"
                          onClick={() => onRemoveDownload(t)}
                          aria-label={`Remove ${t.title} download`}
                          title="Remove download"
                        >
                          <Trash2 size={17} />
                        </button>
                      )}
                      {kind === 'queue' && (
                        <button
                          className="icon-btn danger-hover"
                          onClick={() => onRemoveFromQueue(i, t)}
                          aria-label={`Remove ${t.title} from queue`}
                          title="Remove from queue"
                        >
                          {i === tracks.length - 1 && tracks.length > 1 ? (
                            <X size={18} />
                          ) : (
                            <Trash2 size={17} />
                          )}
                        </button>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
