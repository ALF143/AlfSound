import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Heart,
  Loader2,
  Maximize2,
  MicVocal,
  Minimize2,
  Pause,
  Play,
  Search,
  SkipBack,
  SkipForward,
  Sparkles,
  X,
} from 'lucide-react';
import type { LyricCandidate, LyricLine, LyricsResult, LyricsState, Track } from '../types';
import { fetchLyricsById, searchLyricsCandidates } from '../lib/lyrics';
import { clamp, cx, formatTime } from '../lib/format';
import { Artwork } from './Artwork';
import { AlfSoundLogo } from './Brand';

type Props = {
  track: Track | null;
  lyrics: LyricsState;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  liked: boolean;
  isOpen: boolean;
  vocalReduction: number;
  vocalSupported: boolean;
  onVocalChange: (value: number) => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
  onSeekTime: (seconds: number) => void;
  onToggleLike: (track: Track) => void;
  onSetLyrics: (trackId: string, result: LyricsResult) => void;
  onRetryLyrics: () => void;
};

function findActiveIndex(lines: LyricLine[], time: number): number {
  const t = time + 0.05;
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= t) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

function SyncedLyrics({
  lines,
  currentTime,
  onSeekTime,
}: {
  lines: LyricLine[];
  currentTime: number;
  onSeekTime: (time: number) => void;
}) {
  const activeIndex = useMemo(() => findActiveIndex(lines, currentTime), [lines, currentTime]);

  // Keep a 3-row karaoke window: previous line, active line, next line.
  const start = useMemo(() => {
    const total = lines.length;
    if (total <= 3) return 0;
    if (activeIndex < 0) return 0;
    const desired = activeIndex - 1;
    return clamp(desired, 0, total - 3);
  }, [activeIndex, lines.length]);

  const windowLines = useMemo(
    () =>
      lines.slice(start, start + 3).map((line, i) => ({ line, index: start + i })),
    [lines, start],
  );

  const activeFill = useMemo(() => {
    if (activeIndex < 0) return 0;
    const line = lines[activeIndex];
    const next = lines[activeIndex + 1];
    const span = Math.min((next ? next.time : line.time + 5) - line.time, 6);
    if (span <= 0.05) return 1;
    return clamp((currentTime - line.time) / span, 0, 1);
  }, [activeIndex, currentTime, lines]);

  return (
    <div className="lyrics-window" aria-live="off">
      {windowLines.map(({ line, index: i }) => {
        const state = i === activeIndex ? 'active' : i < activeIndex ? 'past' : 'upcoming';
        return (
          <button
            key={`${line.time}-${i}`}
            type="button"
            className={cx('lyric-line', `is-${state}`)}
            style={
              state === 'active'
                ? ({ '--fill': `${(activeFill * 100).toFixed(1)}%` } as React.CSSProperties)
                : undefined
            }
            onClick={() => onSeekTime(line.time)}
            title={`Jump to ${formatTime(line.time)}`}
          >
            {line.text}
          </button>
        );
      })}
      {activeIndex >= lines.length - 1 && lines.length > 0 && (
        <div className="lyrics-end">
          <Sparkles size={16} />
          <span>End of lyrics</span>
        </div>
      )}
    </div>
  );
}

function PlainLyrics({ text }: { text: string }) {
  const stanzas = useMemo(
    () =>
      text
        .split(/\r?\n\s*\r?\n/)
        .map((s) => s.split(/\r?\n/).filter((l) => l.trim().length > 0))
        .filter((s) => s.length > 0),
    [text],
  );
  return (
    <div className="lyrics-scroll">
      <div className="lyrics-list plain">
        <div className="lyrics-tag">
          <MicVocal size={14} /> Plain lyrics — no timestamps for this track
        </div>
        {stanzas.map((stanza, i) => (
          <p className="lyric-stanza" key={i}>
            {stanza.map((l, j) => (
              <span key={j}>{l}</span>
            ))}
          </p>
        ))}
      </div>
    </div>
  );
}

function LyricsBody({
  lyrics,
  currentTime,
  onSeekTime,
  onOpenManual,
  onRetryLyrics,
}: {
  lyrics: LyricsState;
  currentTime: number;
  onSeekTime: (seconds: number) => void;
  onOpenManual: () => void;
  onRetryLyrics: () => void;
}) {
  return (
    <div className="np-lyrics">
      {lyrics.status === 'loading' && (
        <div className="lyrics-state">
          <Loader2 size={26} className="spin" />
          <p>Finding live lyrics for this track&hellip;</p>
        </div>
      )}

      {lyrics.status === 'synced' && (
        <SyncedLyrics lines={lyrics.lines} currentTime={currentTime} onSeekTime={onSeekTime} />
      )}

      {lyrics.status === 'plain' && <PlainLyrics text={lyrics.text} />}

      {lyrics.status === 'instrumental' && (
        <div className="lyrics-state">
          <div className="empty-icon small">
            <MicVocal size={26} />
          </div>
          <h3>Instrumental track</h3>
          <p>LRCLIB marks this song as instrumental — no lyrics to show. Just enjoy the music.</p>
          <div className="lyrics-actions">
            <button className="btn-secondary btn-small" onClick={onOpenManual}>
              <Search size={15} /> Search manually
            </button>
          </div>
        </div>
      )}

      {(lyrics.status === 'none' || lyrics.status === 'idle') && (
        <div className="lyrics-state">
          <div className="empty-icon small">
            <MicVocal size={26} />
          </div>
          <h3>No synced lyrics found</h3>
          <p>
            LRCLIB didn&apos;t have a match for this video title. Search with the exact artist and
            song name instead.
          </p>
          <div className="lyrics-actions">
            <button className="btn-secondary btn-small" onClick={onOpenManual}>
              <Search size={15} /> Search lyrics
            </button>
            <button className="btn-ghost btn-small" onClick={onRetryLyrics}>
              Try auto-match again
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function NowPlaying({
  track,
  lyrics,
  currentTime,
  duration,
  isPlaying,
  liked,
  isOpen,
  vocalReduction,
  vocalSupported,
  onVocalChange,
  onTogglePlay,
  onNext,
  onPrev,
  onClose,
  onSeekTime,
  onToggleLike,
  onSetLyrics,
  onRetryLyrics,
}: Props) {
  const [manualOpen, setManualOpen] = useState(false);
  const [manualQuery, setManualQuery] = useState('');
  const [manualLoading, setManualLoading] = useState(false);
  const [manualError, setManualError] = useState('');
  const [candidates, setCandidates] = useState<LyricCandidate[] | null>(null);
  const [pickingId, setPickingId] = useState<number | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const manualInputRef = useRef<HTMLInputElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);

  // Reset manual search when the song changes.
  useEffect(() => {
    setManualOpen(false);
    setManualQuery('');
    setCandidates(null);
    setManualError('');
    setManualLoading(false);
    setPickingId(null);
  }, [track?.id]);

  useEffect(() => {
    if (manualOpen) manualInputRef.current?.focus();
  }, [manualOpen]);

  useEffect(() => {
    if (!track && fullscreen) setFullscreen(false);
  }, [track, fullscreen]);

  const closeFullscreen = useCallback(() => {
    setFullscreen(false);
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
  }, []);

  // Enter real browser fullscreen when available; closing also works with Esc.
  useEffect(() => {
    if (!fullscreen) return;
    const el = overlayRef.current;
    if (el?.requestFullscreen && !document.fullscreenElement) {
      el.requestFullscreen().catch(() => {
        // CSS fullscreen overlay still covers the viewport.
      });
    }
    const onFsChange = () => {
      if (!document.fullscreenElement) setFullscreen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeFullscreen();
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKey);
    };
  }, [fullscreen, closeFullscreen]);

  const openManual = () => {
    if (!track) return;
    setManualOpen(true);
    setCandidates(null);
    setManualError('');
    if (!manualQuery.trim()) {
      const q = [track.title, track.artist && !/^unknown artist$/i.test(track.artist) ? track.artist : '']
        .filter(Boolean)
        .join(' ');
      setManualQuery(q);
    }
  };

  const openManualFromFullscreen = () => {
    closeFullscreen();
    openManual();
  };

  const runManualSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = manualQuery.trim();
    if (!q || manualLoading) return;
    setManualLoading(true);
    setManualError('');
    setCandidates(null);
    try {
      const list = await searchLyricsCandidates(q);
      setCandidates(list);
    } catch {
      setManualError('Could not reach LRCLIB. Check your connection and try again.');
    } finally {
      setManualLoading(false);
    }
  };

  const pickCandidate = async (c: LyricCandidate) => {
    if (!track || pickingId !== null) return;
    setPickingId(c.id);
    try {
      const result = await fetchLyricsById(c.id);
      if (result.status !== 'none') {
        onSetLyrics(track.id, result);
        setManualOpen(false);
      } else {
        setManualError('That entry has no usable lyrics. Try another one.');
      }
    } catch {
      setManualError('Could not load those lyrics. Please try again.');
    } finally {
      setPickingId(null);
    }
  };

  const vocalPct = Math.round(clamp(vocalReduction, 0, 1) * 100);
  const progressPct = duration > 0 ? clamp(currentTime / duration, 0, 1) * 100 : 0;

  return (
    <>
      <div
        className={cx('aside-backdrop', isOpen && 'is-visible')}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className={cx('now-playing panel', isOpen && 'is-open')} aria-label="Now playing">
        <div className="np-head">
          <span className="np-label">Now Playing</span>
          <div className="np-head-actions">
            {lyrics.status === 'synced' && (
              <span className="live-badge" title="Lyrics scroll in real time with playback">
                <span className="live-dot" /> Live lyrics
              </span>
            )}
            {track && (
              <button
                className="icon-btn np-expand"
                onClick={() => setFullscreen(true)}
                aria-label="Open fullscreen player"
                title="Fullscreen lyrics & vocal remover"
              >
                <Maximize2 size={17} />
              </button>
            )}
            <button className="icon-btn np-close" onClick={onClose} aria-label="Close now playing panel">
              <X size={20} />
            </button>
          </div>
        </div>

        {!track ? (
          <div className="np-empty">
            <div className="np-empty-art">
              <MicVocal size={46} />
            </div>
            <h3>Nothing playing yet</h3>
            <p>
              Paste a YouTube link on Home or pick a song from Search. Its artwork and real-time
              lyrics will appear here.
            </p>
          </div>
        ) : (
          <>
            <div className="np-track">
              <div className={cx('np-art', isPlaying && 'is-playing')}>
                <Artwork videoId={track.videoId} alt={track.title} localSrc={track.localThumbnail} />
              </div>
              <div className="np-meta">
                <div className="np-title-row">
                  <div className="np-titles">
                    <h2 title={track.title}>{track.title}</h2>
                    <p title={track.artist}>{track.artist}</p>
                  </div>
                  <button
                    className={cx('icon-btn like-btn', liked && 'is-liked')}
                    onClick={() => onToggleLike(track)}
                    aria-label={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                    aria-pressed={liked}
                    title={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                  >
                    <Heart size={22} fill={liked ? 'currentColor' : 'none'} />
                  </button>
                </div>
              </div>
            </div>

            <LyricsBody
              lyrics={lyrics}
              currentTime={currentTime}
              onSeekTime={onSeekTime}
              onOpenManual={openManual}
              onRetryLyrics={onRetryLyrics}
            />

            {manualOpen && (
              <div className="manual-search">
                <div className="manual-head">
                  <strong>Find lyrics manually</strong>
                  <button className="icon-btn" onClick={() => setManualOpen(false)} aria-label="Close lyrics search">
                    <X size={18} />
                  </button>
                </div>
                <form className="manual-form" onSubmit={runManualSearch}>
                  <div className="manual-input">
                    <Search size={16} />
                    <input
                      ref={manualInputRef}
                      value={manualQuery}
                      onChange={(e) => setManualQuery(e.target.value)}
                      placeholder="Artist - Song title"
                      aria-label="Search lyrics by artist and song title"
                    />
                  </div>
                  <button className="btn-primary btn-small" type="submit" disabled={manualLoading || !manualQuery.trim()}>
                    {manualLoading ? <Loader2 size={15} className="spin" /> : 'Go'}
                  </button>
                </form>
                {manualError && (
                  <p className="form-error small" role="alert">
                    <AlertCircle size={14} /> {manualError}
                  </p>
                )}
                {candidates && (
                  <div className="candidate-list">
                    {candidates.length === 0 && (
                      <p className="muted-note">No lyrics entries matched. Try &ldquo;Artist - Title&rdquo;.</p>
                    )}
                    {candidates.map((c) => (
                      <button
                        key={c.id}
                        className="candidate"
                        onClick={() => pickCandidate(c)}
                        disabled={pickingId !== null}
                      >
                        <span className="candidate-main">
                          <strong>{c.trackName}</strong>
                          <small>
                            {c.artistName}
                            {c.albumName ? ` \u00b7 ${c.albumName}` : ''}
                          </small>
                        </span>
                        <span className="candidate-side">
                          {pickingId === c.id ? (
                            <Loader2 size={15} className="spin" />
                          ) : c.hasSynced ? (
                            <span className="pill pill-synced">Synced</span>
                          ) : c.instrumental ? (
                            <span className="pill">Instrumental</span>
                          ) : (
                            <span className="pill">Plain</span>
                          )}
                          <small>{formatTime(c.duration)}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {!manualOpen && (
              <div className="np-foot">
                <button className="link-btn" onClick={openManual}>
                  <Search size={13} /> Wrong lyrics? Search manually
                </button>
                <button className="link-btn" onClick={() => setFullscreen(true)}>
                  <Maximize2 size={13} /> Fullscreen
                </button>
                {lyrics.status === 'synced' && (
                  <a
                    className="np-source"
                    href="https://lrclib.net"
                    target="_blank"
                    rel="noreferrer"
                    title="Lyrics provided by LRCLIB"
                  >
                    Lyrics via LRCLIB
                  </a>
                )}
              </div>
            )}
          </>
        )}
      </aside>

      {fullscreen && track && (
        <div
          ref={overlayRef}
          className="np-fullscreen"
          role="dialog"
          aria-modal="true"
          aria-label="Fullscreen player"
        >
          <div className="npfs-glow" aria-hidden="true" />
          <header className="npfs-head">
            <span className="npfs-brand">
              <AlfSoundLogo size={30} />
              <span>AlfSound</span>
            </span>
            <div className="npfs-head-actions">
              <button className="btn-ghost btn-small" onClick={openManualFromFullscreen}>
                <Search size={15} /> Wrong lyrics?
              </button>
              <button
                className="icon-btn npfs-close"
                onClick={closeFullscreen}
                aria-label="Exit fullscreen"
                title="Exit fullscreen (Esc)"
              >
                <Minimize2 size={22} />
              </button>
            </div>
          </header>

          <div className="npfs-body">
            <section className="npfs-side">
              <div className={cx('npfs-art', isPlaying && 'is-playing')}>
                <Artwork videoId={track.videoId} alt={track.title} localSrc={track.localThumbnail} />
              </div>
              <div className="npfs-meta">
                <h2 title={track.title}>{track.title}</h2>
                <p title={track.artist}>{track.artist}</p>
              </div>

              <div className="npfs-vocal">
                <div className="npfs-vocal-head">
                  <span className="npfs-vocal-title">
                    <MicVocal size={17} /> Vocal remover
                  </span>
                  <span className="npfs-vocal-value">{vocalPct}%</span>
                </div>
                <input
                  className="npfs-range"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={vocalPct}
                  disabled={!vocalSupported}
                  onChange={(e) => onVocalChange(Number(e.target.value) / 100)}
                  aria-label="Vocal removal amount"
                  style={{ '--fill': `${vocalPct}%` } as React.CSSProperties}
                />
                <div className="npfs-vocal-scale">
                  <span>Original</span>
                  <span>Instrumental</span>
                </div>
                <p className="npfs-vocal-hint">
                  {vocalSupported
                    ? 'Slide right to lower the singer\u2019s voice. At 100% (Instrumental) center vocals are removed while the bass and stereo instruments stay. 0% is the exact original track. Headphones recommended.'
                    : 'Vocal remover needs a connection or a downloaded song. Download this song while online, then use the slider offline too.'}
                </p>
              </div>

              <div className="npfs-transport">
                <button className="icon-btn" onClick={onPrev} aria-label="Previous track">
                  <SkipBack size={24} fill="currentColor" />
                </button>
                <button
                  className="npfs-play"
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? (
                    <Pause size={28} fill="currentColor" />
                  ) : (
                    <Play size={28} fill="currentColor" />
                  )}
                </button>
                <button className="icon-btn" onClick={onNext} aria-label="Next track">
                  <SkipForward size={24} fill="currentColor" />
                </button>
              </div>

              <div className="npfs-seek">
                <span>{formatTime(currentTime)}</span>
                <input
                  className="npfs-range"
                  type="range"
                  min={0}
                  max={Math.max(1, Math.round(duration))}
                  step={1}
                  value={Math.min(Math.round(currentTime), Math.max(1, Math.round(duration)))}
                  onChange={(e) => onSeekTime(Number(e.target.value))}
                  aria-label="Seek"
                  style={{ '--fill': `${progressPct}%` } as React.CSSProperties}
                />
                <span>{formatTime(duration)}</span>
              </div>
            </section>

            <section className="npfs-lyrics-wrap">
              <div className="npfs-lyrics-head">
                <MicVocal size={16} />
                <span>{lyrics.status === 'synced' ? 'Live synced lyrics' : 'Lyrics'}</span>
              </div>
              <LyricsBody
                lyrics={lyrics}
                currentTime={currentTime}
                onSeekTime={onSeekTime}
                onOpenManual={openManualFromFullscreen}
                onRetryLyrics={onRetryLyrics}
              />
            </section>
          </div>
        </div>
      )}
    </>
  );
}
