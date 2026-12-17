import {
  Check,
  Download,
  Heart,
  ListMusic,
  Loader2,
  MicVocal,
  Music,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { RepeatMode, Track } from '../types';
import { cx, formatTime } from '../lib/format';
import { Artwork } from './Artwork';
import { ProgressBar } from './ProgressBar';

type Props = {
  track: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  liked: boolean;
  downloaded: boolean;
  downloadProgress: number | null;
  nowPlayingOpen: boolean;
  queueCount: number;
  onToggleDownload: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (seconds: number) => void;
  onSeekPreview?: (seconds: number) => void;
  onVolumeChange: (v: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: () => void;
  onToggleNowPlaying: () => void;
  onOpenQueue: () => void;
};

export function PlayerBar({
  track,
  isPlaying,
  currentTime,
  duration,
  volume,
  muted,
  shuffle,
  repeat,
  liked,
  downloaded,
  downloadProgress,
  nowPlayingOpen,
  queueCount,
  onToggleDownload,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onSeekPreview,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onToggleNowPlaying,
  onOpenQueue,
}: Props) {
  const hasTrack = Boolean(track);
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  const repeatTitle =
    repeat === 'one' ? 'Repeat one' : repeat === 'all' ? 'Repeat all' : 'Repeat off';

  return (
    <footer className="player-bar panel" aria-label="Player">
      <div className="player-left">
        {track ? (
          <>
            <div className="player-art">
              <Artwork videoId={track.videoId} alt={track.title} localSrc={track.localThumbnail} />
            </div>
            <div className="player-titles">
              <span className="player-title" title={track.title}>
                {track.title}
              </span>
              <span className="player-artist" title={track.artist}>
                {track.artist}
              </span>
            </div>
            <button
              className={cx('icon-btn like-btn', liked && 'is-liked')}
              onClick={onToggleLike}
              aria-label={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
              aria-pressed={liked}
              title={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
            >
              <Heart size={19} fill={liked ? 'currentColor' : 'none'} />
            </button>
            <button
              className={cx('icon-btn download-btn', downloaded && 'is-downloaded')}
              onClick={onToggleDownload}
              disabled={downloadProgress !== null}
              aria-label={
                downloadProgress !== null
                  ? 'Downloading song'
                  : downloaded
                    ? 'Remove download'
                    : 'Download song for offline'
              }
              aria-pressed={downloaded}
              title={
                downloadProgress !== null
                  ? `Downloading\u2026 ${Math.round(downloadProgress * 100)}%`
                  : downloaded
                    ? 'Downloaded — click to remove'
                    : 'Download for offline'
              }
            >
              {downloadProgress !== null ? (
                <Loader2 size={19} className="spin" />
              ) : downloaded ? (
                <Check size={19} />
              ) : (
                <Download size={19} />
              )}
            </button>
          </>
        ) : (
          <>
            <div className="player-art player-art-empty">
              <Music size={22} />
            </div>
            <div className="player-titles">
              <span className="player-title">Nothing playing</span>
              <span className="player-artist">Paste a YouTube link on Home to start</span>
            </div>
          </>
        )}
      </div>

      <div className="player-center">
        <div className="player-controls">
          <button
            className={cx('icon-btn control-btn hide-sm', shuffle && 'is-active')}
            onClick={onToggleShuffle}
            aria-label={shuffle ? 'Disable shuffle' : 'Enable shuffle'}
            aria-pressed={shuffle}
            title={shuffle ? 'Shuffle on' : 'Shuffle off'}
          >
            <Shuffle size={18} />
          </button>
          <button
            className="icon-btn control-btn"
            onClick={onPrev}
            disabled={!hasTrack}
            aria-label="Previous track"
            title="Previous"
          >
            <SkipBack size={22} fill="currentColor" />
          </button>
          <button
            className="play-btn"
            onClick={onTogglePlay}
            disabled={!hasTrack}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
          >
            {isPlaying ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}
          </button>
          <button
            className="icon-btn control-btn"
            onClick={onNext}
            disabled={!hasTrack}
            aria-label="Next track"
            title="Next"
          >
            <SkipForward size={22} fill="currentColor" />
          </button>
          <button
            className={cx('icon-btn control-btn hide-sm', repeat !== 'off' && 'is-active')}
            onClick={onCycleRepeat}
            aria-label={`${repeatTitle} — click to change`}
            title={repeatTitle}
          >
            {repeat === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
            {repeat === 'one' && <span className="repeat-one-dot" aria-hidden="true" />}
          </button>
        </div>
        <div className="player-progress">
          <span className="time-label">{formatTime(currentTime)}</span>
          <ProgressBar
            value={Math.min(currentTime, duration || currentTime)}
            max={duration}
            onSeek={onSeek}
            onSeekPreview={onSeekPreview}
            ariaLabel="Seek"
            className="seek-bar"
            disabled={!hasTrack}
            keyStep={5}
          />
          <span className="time-label">{formatTime(duration)}</span>
        </div>
      </div>

      <div className="player-right">
        <button
          className={cx('icon-btn np-toggle', nowPlayingOpen && 'is-active')}
          onClick={onToggleNowPlaying}
          aria-label={nowPlayingOpen ? 'Hide now playing and lyrics' : 'Show now playing and lyrics'}
          aria-pressed={nowPlayingOpen}
          title="Now playing & live lyrics"
        >
          <MicVocal size={19} />
          <span className="np-toggle-label">Lyrics</span>
        </button>
        <button
          className="icon-btn hide-md"
          onClick={onOpenQueue}
          aria-label="Open queue"
          title={`Queue (${queueCount})`}
        >
          <ListMusic size={19} />
        </button>
        <div className="volume-wrap hide-md">
          <button
            className="icon-btn"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute' : 'Mute'}
            title={muted ? 'Unmute (M)' : 'Mute (M)'}
          >
            <VolumeIcon size={19} />
          </button>
          <ProgressBar
            value={muted ? 0 : volume}
            max={1}
            onSeek={(v) => {
              onVolumeChange(v);
            }}
            ariaLabel="Volume"
            className="volume-bar"
            keyStep={0.05}
          />
        </div>
      </div>
    </footer>
  );
}
