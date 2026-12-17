import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LyricsResult, LyricsState, RepeatMode, Track, View } from './types';
import { clamp, cx } from './lib/format';
import { fetchLyrics } from './lib/lyrics';
import { loadJson, saveJson, STORAGE_KEYS } from './lib/storage';
import {
  deleteOfflineTrack,
  fetchThumbnailDataUrl,
  getOrCreateOfflineUrl,
  listOfflineMeta,
  revokeOfflineUrl,
  saveOfflineTrack,
  type OfflineTrackMeta,
} from './lib/offline';
import { useYouTubePlayer, YT_PLAYER_HOST_ID } from './hooks/useYouTubePlayer';
import { Sidebar } from './components/Sidebar';
import { HomeView } from './components/HomeView';
import { SearchView } from './components/SearchView';
import { TrackListView } from './components/TrackListView';
import { NowPlaying } from './components/NowPlaying';
import { PlayerBar } from './components/PlayerBar';

type StoredPlayer = {
  queue: Track[];
  index: number;
  volume: number;
  shuffle: boolean;
  repeat: RepeatMode;
  position?: number;
};

const isMobileViewport = () =>
  typeof window !== 'undefined' && window.matchMedia('(max-width: 1199px)').matches;

export default function App() {
  const stored = useMemo(
    () => loadJson<Partial<StoredPlayer>>(STORAGE_KEYS.player, {}),
    [],
  );

  const [queue, setQueue] = useState<Track[]>(() => (Array.isArray(stored.queue) ? stored.queue : []));
  const [index, setIndex] = useState<number>(() => {
    const len = Array.isArray(stored.queue) ? stored.queue.length : 0;
    if (!len) return 0;
    return clamp(typeof stored.index === 'number' ? stored.index : 0, 0, len - 1);
  });
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(() =>
    typeof stored.position === 'number' && Number.isFinite(stored.position) && stored.position > 0
      ? stored.position
      : 0,
  );
  const [duration, setDuration] = useState(() => {
    const list = Array.isArray(stored.queue) ? stored.queue : [];
    const idx = list.length ? clamp(typeof stored.index === 'number' ? stored.index : 0, 0, list.length - 1) : 0;
    return list[idx]?.duration ?? 0;
  });
  const [volume, setVolume] = useState(() =>
    typeof stored.volume === 'number' ? clamp(stored.volume, 0, 1) : 0.8,
  );
  const [muted, setMuted] = useState(false);
  const [shuffle, setShuffle] = useState(Boolean(stored.shuffle));
  const [repeat, setRepeat] = useState<RepeatMode>(
    stored.repeat === 'all' || stored.repeat === 'one' ? stored.repeat : 'off',
  );

  const [liked, setLiked] = useState<Track[]>(() => loadJson<Track[]>(STORAGE_KEYS.liked, []));
  const [recent, setRecent] = useState<Track[]>(() => loadJson<Track[]>(STORAGE_KEYS.recent, []));

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const [offlineMeta, setOfflineMeta] = useState<Record<string, OfflineTrackMeta>>({});
  const [offlineLoaded, setOfflineLoaded] = useState(false);
  const [downloading, setDownloading] = useState<Record<string, number>>({});

  const [view, setView] = useState<View>('home');
  const [searchSeed, setSearchSeed] = useState<{ query: string; ts: number } | null>(null);
  const [asideOpen, setAsideOpen] = useState<boolean>(() => !isMobileViewport());

  const [lyrics, setLyrics] = useState<LyricsState>({ status: 'idle' });
  const [lyricsOverrides, setLyricsOverrides] = useState<Record<string, LyricsResult>>(() =>
    loadJson<Record<string, LyricsResult>>(STORAGE_KEYS.lyricsOverride, {}),
  );
  const [retryNonce, setRetryNonce] = useState(0);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const toastTimer = useRef<number | null>(null);

  const current: Track | null = queue[index] ?? null;

  // ---- Refs that always hold the latest state (used by player event handlers) ----
  const queueRef = useRef(queue);
  const indexRef = useRef(index);
  const currentRef = useRef<Track | null>(current);
  const isPlayingRef = useRef(isPlaying);
  const durationRef = useRef(duration);
  const repeatRef = useRef(repeat);
  const shuffleRef = useRef(shuffle);
  const likedRef = useRef(liked);
  const lyricsOverridesRef = useRef(lyricsOverrides);
  const isOnlineRef = useRef(isOnline);
  const offlineMetaRef = useRef(offlineMeta);
  const downloadingRef = useRef(downloading);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const engineModeRef = useRef<'yt' | 'local' | 'stream'>('yt');
  const localVideoIdRef = useRef<string | null>(null);
  const localUrlRef = useRef<string | null>(null);
  const localObjectUrlsRef = useRef<Map<string, string>>(new Map());
  const loadTokenRef = useRef(0);
  const volumeRef = useRef(volume);
  const mutedRef = useRef(muted);
  const currentTimeRef = useRef(currentTime);
  const seekingUiRef = useRef(false);
  const seekHoldRef = useRef<{ videoId: string; target: number; until: number } | null>(null);
  const pendingAudioSeekRef = useRef<{ videoId: string; time: number } | null>(null);
  const wantsPlayRef = useRef(false);
  const switchingTrackRef = useRef(false);
  queueRef.current = queue;
  indexRef.current = index;
  currentRef.current = current;
  isPlayingRef.current = isPlaying;
  durationRef.current = duration;
  repeatRef.current = repeat;
  shuffleRef.current = shuffle;
  likedRef.current = liked;
  lyricsOverridesRef.current = lyricsOverrides;
  isOnlineRef.current = isOnline;
  offlineMetaRef.current = offlineMeta;
  downloadingRef.current = downloading;
  volumeRef.current = volume;
  mutedRef.current = muted;
  currentTimeRef.current = currentTime;

  const syncEngineTime = useCallback((time: number, isAudioSeeking = false) => {
    if (seekingUiRef.current || isAudioSeeking) return;
    const activeVideoId = currentRef.current?.videoId;
    if (!activeVideoId) return;
    if (pendingAudioSeekRef.current?.videoId === activeVideoId) return;
    const hold = seekHoldRef.current;
    if (hold) {
      if (hold.videoId !== activeVideoId || performance.now() >= hold.until) {
        seekHoldRef.current = null;
      } else if (Math.abs(time - hold.target) <= 1.25) {
        seekHoldRef.current = null;
      } else {
        return;
      }
    }
    currentTimeRef.current = time;
    setCurrentTime((prev) => (Math.abs(prev - time) >= 0.04 ? time : prev));
  }, []);

  const showToast = useCallback((text: string) => {
    setToast({ id: Date.now(), text });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => {
      setToast(null);
      toastTimer.current = null;
    }, 3400);
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    },
    [],
  );

  // ---- Offline library & connection state ----
  useEffect(() => {
    let cancelled = false;
    listOfflineMeta()
      .then((list) => {
        if (cancelled) return;
        const map: Record<string, OfflineTrackMeta> = {};
        for (const meta of list) map[meta.id] = meta;
        setOfflineMeta(map);
      })
      .catch(() => {
        // IndexedDB unavailable — downloads simply stay disabled.
      })
      .finally(() => {
        if (!cancelled) setOfflineLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const urls = localObjectUrlsRef.current;
    return () => {
      for (const url of urls.values()) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, []);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      showToast('Back online');
    };
    const handleOffline = () => {
      setIsOnline(false);
      showToast('You\u2019re offline \u2014 showing downloaded songs only');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [showToast]);

  // ---- Playback engine: YouTube IFrame when online + local <audio> for downloads ----
  const endedRef = useRef<() => void>(() => {});
  const errorRef = useRef<(code: number) => void>(() => {});
  const stateRef = useRef<(state: number) => void>(() => {});

  const { api: ytPlayer } = useYouTubePlayer({
    onEnded: () => endedRef.current(),
    onError: (code) => errorRef.current(code),
    onStateChange: (state) => stateRef.current(state),
  });
  const ytPlayerRef = useRef(ytPlayer);
  ytPlayerRef.current = ytPlayer;

  const loadTrackIntoEngine = useCallback(
    async (track: Track, autoplay: boolean, startAt?: number) => {
      const token = ++loadTokenRef.current;
      const ytApi = ytPlayerRef.current;
      switchingTrackRef.current = autoplay;
      if (!autoplay) {
        audioElRef.current?.pause();
      }
      localVideoIdRef.current = null;
      if (startAt && startAt > 0) {
        pendingAudioSeekRef.current = { videoId: track.videoId, time: startAt };
        seekHoldRef.current = {
          videoId: track.videoId,
          target: startAt,
          until: performance.now() + 2500,
        };
      }
      const meta = offlineMetaRef.current[track.id];

      const startAudioElement = (url: string) => {
        const el = audioElRef.current;
        if (!el) return false;
        try {
          ytApi.pause();
        } catch {
          // ignore
        }
        engineModeRef.current = 'local';
        localVideoIdRef.current = track.videoId;
        if (localUrlRef.current !== url) {
          el.src = url;
          localUrlRef.current = url;
          el.load();
        } else {
          const pendingSeek =
            pendingAudioSeekRef.current?.videoId === track.videoId
              ? pendingAudioSeekRef.current.time
              : startAt && startAt > 0
                ? startAt
                : 0;
          if (el.readyState >= 1) {
            pendingAudioSeekRef.current = null;
            try {
              el.currentTime = pendingSeek;
            } catch {
              // ignore
            }
          }
        }
        el.volume = volumeRef.current;
        el.muted = mutedRef.current;
        if (autoplay) {
          el.play()
            .then(() => {
              if (token === loadTokenRef.current) switchingTrackRef.current = false;
            })
            .catch(() => {
              if (token !== loadTokenRef.current) return;
              switchingTrackRef.current = false;
              setIsPlaying(false);
              if (!document.hidden) {
                wantsPlayRef.current = false;
                showToast('Could not play the downloaded file.');
              }
            });
        } else {
          switchingTrackRef.current = false;
          el.pause();
        }
        return true;
      };

      if (meta) {
        const cachedUrl = localObjectUrlsRef.current.get(track.id);
        if (cachedUrl && startAudioElement(cachedUrl)) {
          return;
        }
        try {
          const url = await getOrCreateOfflineUrl(track.id, localObjectUrlsRef.current);
          if (token !== loadTokenRef.current) return;
          if (url && startAudioElement(url)) {
            return;
          }
        } catch {
          // Fall through to online streaming below.
        }
      }

      if (!isOnlineRef.current) {
        switchingTrackRef.current = false;
        wantsPlayRef.current = false;
        engineModeRef.current = 'local';
        localVideoIdRef.current = null;
        audioElRef.current?.pause();
        try {
          ytApi.pause();
        } catch {
          // ignore
        }
        setIsPlaying(false);
        showToast('This song isn\u2019t downloaded, so it can\u2019t play offline.');
        return;
      }

      const el = audioElRef.current;
      if (!el) {
        const resumeAt =
          pendingAudioSeekRef.current?.videoId === track.videoId
            ? pendingAudioSeekRef.current.time
            : (startAt ?? 0);
        pendingAudioSeekRef.current = null;
        engineModeRef.current = 'yt';
        localVideoIdRef.current = null;
        ytApi.load(track.videoId, autoplay, resumeAt);
        if (!autoplay) switchingTrackRef.current = false;
        return;
      }

      try {
        ytApi.pause();
      } catch {
        // ignore
      }
      engineModeRef.current = 'stream';
      localVideoIdRef.current = track.videoId;
      localUrlRef.current = null;
      el.src = `/api/audio?id=${encodeURIComponent(track.videoId)}`;
      el.load();
      el.volume = volumeRef.current;
      el.muted = mutedRef.current;
      if (autoplay) {
        el.play()
          .then(() => {
            if (token === loadTokenRef.current) switchingTrackRef.current = false;
          })
          .catch(() => {
            if (token !== loadTokenRef.current) return;
            // A browser may reject the direct audio stream; fall back to the YouTube embed.
            const resumeAt =
              pendingAudioSeekRef.current?.videoId === track.videoId
                ? pendingAudioSeekRef.current.time
                : currentTimeRef.current;
            pendingAudioSeekRef.current = null;
            engineModeRef.current = 'yt';
            localVideoIdRef.current = null;
            localUrlRef.current = null;
            ytApi.load(track.videoId, true, resumeAt);
          });
      } else {
        switchingTrackRef.current = false;
        el.pause();
      }
    },
    [showToast],
  );

  const player = useMemo(
    () => ({
      play: () => {
        if (engineModeRef.current !== 'yt') {
          audioElRef.current?.play().catch(() => {
            // ignore
          });
        } else {
          ytPlayerRef.current.play();
        }
      },
      pause: () => {
        if (engineModeRef.current !== 'yt') audioElRef.current?.pause();
        else ytPlayerRef.current.pause();
      },
      seek: (seconds: number) => {
        const target = Math.max(0, seconds);
        if (engineModeRef.current !== 'yt') {
          const el = audioElRef.current;
          if (el && el.readyState >= 1) {
            pendingAudioSeekRef.current = null;
            try {
              el.currentTime = target;
            } catch {
              // ignore
            }
          } else if (currentRef.current) {
            pendingAudioSeekRef.current = { videoId: currentRef.current.videoId, time: target };
          }
        } else {
          pendingAudioSeekRef.current = null;
          ytPlayerRef.current.seek(target);
        }
      },
      setVolume: (v: number) => {
        const el = audioElRef.current;
        if (el) el.volume = clamp(v, 0, 100) / 100;
        ytPlayerRef.current.setVolume(v);
      },
      setMuted: (mutedNow: boolean) => {
        const el = audioElRef.current;
        if (el) el.muted = mutedNow;
        ytPlayerRef.current.setMuted(mutedNow);
      },
      getTime: () => {
        if (engineModeRef.current !== 'yt') {
          const el = audioElRef.current;
          const t = el?.currentTime;
          return typeof t === 'number' && Number.isFinite(t) ? t : 0;
        }
        return ytPlayerRef.current.getTime();
      },
      getDuration: () => {
        if (engineModeRef.current !== 'yt') {
          const el = audioElRef.current;
          const d = el?.duration;
          return typeof d === 'number' && Number.isFinite(d) && d > 0 ? d : 0;
        }
        return ytPlayerRef.current.getDuration();
      },
      getVideoId: () =>
        engineModeRef.current !== 'yt'
          ? localVideoIdRef.current
          : ytPlayerRef.current.getVideoId(),
    }),
    [],
  );

  // ---- Core playback actions ----
  const addRecent = useCallback((track: Track) => {
    setRecent((prev) => [track, ...prev.filter((t) => t.id !== track.id)].slice(0, 40));
  }, []);

  const playIndex = useCallback(
    (list: Track[], idx: number) => {
      const t = list[idx];
      if (!t) return;
      const nextDuration = t.duration ?? 0;
      currentRef.current = t;
      durationRef.current = nextDuration;
      currentTimeRef.current = 0;
      isPlayingRef.current = true;
      wantsPlayRef.current = true;
      seekingUiRef.current = false;
      seekHoldRef.current = null;
      pendingAudioSeekRef.current = null;
      setQueue(list);
      setIndex(idx);
      setDuration(nextDuration);
      setCurrentTime(0);
      setIsPlaying(true);
      void loadTrackIntoEngine(t, true);
      addRecent(t);
    },
    [loadTrackIntoEngine, addRecent],
  );

  const playTrack = useCallback(
    (track: Track, list?: Track[]) => {
      if (list && list.length) {
        const idx = list.findIndex((t) => t.id === track.id);
        if (idx >= 0) {
          playIndex(list, idx);
          return;
        }
        playIndex([track], 0);
        return;
      }
      const q = queueRef.current;
      const existing = q.findIndex((t) => t.id === track.id);
      if (existing >= 0) {
        playIndex(q, existing);
        return;
      }
      if (q.length === 0) {
        playIndex([track], 0);
        return;
      }
      const nextList = [...q];
      nextList.splice(indexRef.current + 1, 0, track);
      playIndex(nextList, indexRef.current + 1);
    },
    [playIndex],
  );

  const previewSeek = useCallback((seconds: number) => {
    seekingUiRef.current = true;
    const d = durationRef.current;
    const target = clamp(seconds, 0, d > 0 ? d : Math.max(0, seconds));
    currentTimeRef.current = target;
    setCurrentTime(target);
  }, []);

  const seekTo = useCallback(
    (seconds: number) => {
      seekingUiRef.current = false;
      const d = durationRef.current;
      const target = clamp(seconds, 0, d > 0 ? d : Math.max(0, seconds));
      if (currentRef.current) {
        seekHoldRef.current = {
          videoId: currentRef.current.videoId,
          target,
          until: performance.now() + 2500,
        };
      }
      player.seek(target);
      currentTimeRef.current = target;
      setCurrentTime(target);
    },
    [player],
  );

  const togglePlay = useCallback(() => {
    const t = currentRef.current;
    if (!t) {
      showToast('Paste a YouTube link on Home to start playing');
      return;
    }
    if (isPlayingRef.current) {
      wantsPlayRef.current = false;
      switchingTrackRef.current = false;
      player.pause();
      setIsPlaying(false);
      return;
    }
    wantsPlayRef.current = true;
    if (player.getVideoId() !== t.videoId) {
      const nextDuration = t.duration ?? 0;
      const resumeAt = currentTimeRef.current > 0 ? currentTimeRef.current : undefined;
      durationRef.current = nextDuration;
      seekingUiRef.current = false;
      seekHoldRef.current = null;
      pendingAudioSeekRef.current = null;
      setDuration(nextDuration);
      void loadTrackIntoEngine(t, true, resumeAt);
    } else {
      const d = durationRef.current;
      if (d > 0 && player.getTime() >= d - 0.3) {
        seekTo(0);
      }
      player.play();
    }
    setIsPlaying(true);
    addRecent(t);
  }, [player, loadTrackIntoEngine, showToast, addRecent, seekTo]);

  const computeNextIndex = useCallback((auto: boolean): number | null => {
    const q = queueRef.current;
    const i = indexRef.current;
    if (q.length === 0) return null;
    if (auto && repeatRef.current === 'one') return i;
    if (q.length === 1) {
      if (!auto || repeatRef.current === 'all') return 0;
      return null;
    }
    if (shuffleRef.current) {
      let n = i;
      for (let k = 0; k < 40 && n === i; k++) n = Math.floor(Math.random() * q.length);
      return n;
    }
    if (i + 1 < q.length) return i + 1;
    if (repeatRef.current === 'all' || !auto) return 0;
    return null;
  }, []);

  const nextTrack = useCallback(() => {
    const n = computeNextIndex(false);
    if (n !== null) playIndex(queueRef.current, n);
  }, [computeNextIndex, playIndex]);

  const prevTrack = useCallback(() => {
    const q = queueRef.current;
    if (!q.length) return;
    if (player.getTime() > 3 || q.length === 1) {
      seekTo(0);
      return;
    }
    const i = indexRef.current;
    if (i > 0) playIndex(q, i - 1);
    else if (repeatRef.current === 'all') playIndex(q, q.length - 1);
    else {
      seekTo(0);
    }
  }, [player, playIndex, seekTo]);

  endedRef.current = () => {
    const t = currentRef.current;
    if (!t) return;
    if (repeatRef.current === 'one') {
      wantsPlayRef.current = true;
      seekTo(0);
      player.play();
      setIsPlaying(true);
      return;
    }
    const n = computeNextIndex(true);
    if (n !== null) {
      playIndex(queueRef.current, n);
    } else {
      wantsPlayRef.current = false;
      switchingTrackRef.current = false;
      seekingUiRef.current = false;
      seekHoldRef.current = null;
      pendingAudioSeekRef.current = null;
      currentTimeRef.current = 0;
      setIsPlaying(false);
      setCurrentTime(0);
    }
  };

  errorRef.current = (code: number) => {
    switchingTrackRef.current = false;
    wantsPlayRef.current = false;
    setIsPlaying(false);
    let msg = 'Playback failed. Please try another video.';
    if (code === 100) msg = 'This video is unavailable (removed, private or region-locked).';
    else if (code === 101 || code === 150)
      msg = 'The owner disabled playback outside YouTube for this video. Try a different link.';
    else if (code === 2) msg = 'That YouTube link is invalid.';
    else if (code === 5) msg = 'This video can\u2019t be played in the embedded player. Try another one.';
    showToast(msg);
  };

  stateRef.current = (state: number) => {
    if (state === 1) {
      switchingTrackRef.current = false;
      wantsPlayRef.current = true;
      setIsPlaying(true);
    } else if (state === 2 || state === 0) {
      if (state === 2 && (document.hidden || switchingTrackRef.current)) return;
      if (state === 2) wantsPlayRef.current = false;
      setIsPlaying(false);
    }
    // -1 (unstarted), 3 (buffering) and 5 (cued) leave the optimistic state alone.
  };

  // ---- Player housekeeping effects ----
  // Declare media playback intent on browsers supporting Navigator.audioSession (iOS Safari).
  useEffect(() => {
    try {
      const nav = navigator as Navigator & { audioSession?: { type: string } };
      if (nav.audioSession) nav.audioSession.type = 'playback';
    } catch {
      // Ignore unsupported audioSession API.
    }
  }, []);

  // Restore the last track (cued, not autoplaying). Downloaded tracks restore even offline.
  const initialPositionRef = useRef<number | undefined>(
    typeof stored.position === 'number' && Number.isFinite(stored.position) && stored.position > 0
      ? stored.position
      : undefined,
  );
  useEffect(() => {
    if (!offlineLoaded) return;
    const t = currentRef.current;
    if (!t) return;
    if (player.getVideoId() !== t.videoId) {
      const pos = initialPositionRef.current;
      initialPositionRef.current = undefined;
      void loadTrackIntoEngine(t, false, pos);
    }
  }, [offlineLoaded, player, loadTrackIntoEngine]);

  // Pre-warm offline blob URLs for upcoming queue items so background auto-advance stays synchronous.
  useEffect(() => {
    const candidates: Track[] = [];
    if (queue[index + 1]) candidates.push(queue[index + 1]);
    if (repeat === 'all' && queue[0] && queue[0].id !== queue[index]?.id) candidates.push(queue[0]);
    for (const c of candidates) {
      if (offlineMeta[c.id] && !localObjectUrlsRef.current.has(c.id)) {
        void getOrCreateOfflineUrl(c.id, localObjectUrlsRef.current).catch(() => {});
      }
    }
  }, [queue, index, repeat, offlineMeta]);

  // Resync UI & resume backgrounded/suspended playback when returning to the web tab.
  useEffect(() => {
    const persistSnapshot = () => {
      saveJson(STORAGE_KEYS.player, {
        queue: queueRef.current,
        index: indexRef.current,
        volume: volumeRef.current,
        shuffle: shuffleRef.current,
        repeat: repeatRef.current,
        position: currentTimeRef.current,
      } satisfies StoredPlayer);
    };

    const syncAndResumeOnReturn = () => {
      if (document.visibilityState === 'hidden') {
        persistSnapshot();
        return;
      }
      const t = currentRef.current;
      if (!t) return;

      // Immediately catch up time, duration, and lyrics after background throttling.
      if (engineModeRef.current !== 'yt') {
        if (localVideoIdRef.current === t.videoId) {
          syncEngineTime(player.getTime(), Boolean(audioElRef.current?.seeking));
        }
      } else {
        syncEngineTime(player.getTime(), false);
      }
      const d = player.getDuration();
      if (d > 0 && Math.abs(d - durationRef.current) > 0.6) {
        durationRef.current = d;
        setDuration(d);
      }

      if (!wantsPlayRef.current) return;

      if (engineModeRef.current !== 'yt') {
        const el = audioElRef.current;
        if (!el) return;
        if (el.ended) {
          endedRef.current();
          return;
        }
        if (localVideoIdRef.current !== t.videoId) {
          void loadTrackIntoEngine(t, true, currentTimeRef.current);
          return;
        }
        if (el.paused) {
          setIsPlaying(true);
          el.play().catch(() => {
            setIsPlaying(false);
          });
        }
      } else {
        const st = ytPlayerRef.current.getState();
        if (st === 0) {
          endedRef.current();
          return;
        }
        if (st !== 1 && st !== 3) {
          setIsPlaying(true);
          ytPlayerRef.current.play();
        }
      }
    };

    document.addEventListener('visibilitychange', syncAndResumeOnReturn);
    window.addEventListener('pageshow', syncAndResumeOnReturn);
    window.addEventListener('pagehide', persistSnapshot);
    return () => {
      document.removeEventListener('visibilitychange', syncAndResumeOnReturn);
      window.removeEventListener('pageshow', syncAndResumeOnReturn);
      window.removeEventListener('pagehide', persistSnapshot);
    };
  }, [player, loadTrackIntoEngine, syncEngineTime]);

  // Apply volume / mute to whichever engine is active.
  useEffect(() => {
    player.setVolume(volume * 100);
    player.setMuted(muted);
  }, [player, volume, muted]);

  // Poll playback time while playing (throttled to ~10 updates/sec).
  useEffect(() => {
    let raf = 0;
    let last = 0;
    const tick = (ts: number) => {
      raf = requestAnimationFrame(tick);
      if (ts - last < 100) return;
      last = ts;
      if (!isPlayingRef.current || !currentRef.current) return;
      if (!player.getVideoId()) return;
      if (engineModeRef.current !== 'yt') {
        if (localVideoIdRef.current !== currentRef.current.videoId) return;
        syncEngineTime(player.getTime(), Boolean(audioElRef.current?.seeking));
      } else {
        syncEngineTime(player.getTime(), false);
      }
      const d = player.getDuration();
      if (d > 0 && Math.abs(d - durationRef.current) > 0.6) {
        durationRef.current = d;
        setDuration(d);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [player, syncEngineTime]);

  // ---- Lyrics: fetch whenever the current track changes (or user retries) ----
  const currentId = current?.id ?? null;
  useEffect(() => {
    if (!currentId) {
      setLyrics({ status: 'idle' });
      return;
    }
    const override = lyricsOverridesRef.current[currentId];
    if (override) {
      setLyrics(override);
      return;
    }
    const track = currentRef.current;
    if (!track || track.id !== currentId) return;

    let cancelled = false;
    const controller = new AbortController();
    setLyrics({ status: 'loading' });

    (async () => {
      let d = track.duration ?? 0;
      if (!d) {
        // The player reports the real duration once the video starts loading.
        const startWait = Date.now();
        while (!cancelled && Date.now() - startWait < 2500) {
          if (durationRef.current > 0) {
            d = durationRef.current;
            break;
          }
          await new Promise((r) => window.setTimeout(r, 120));
        }
      }
      try {
        const res = await fetchLyrics(
          { title: track.title, artist: track.artist, duration: d || undefined, rawTitle: track.rawTitle },
          controller.signal,
        );
        if (!cancelled) setLyrics(res);
      } catch (err) {
        if (cancelled || (err as Error)?.name === 'AbortError') return;
        setLyrics({ status: 'none' });
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [currentId, retryNonce]);

  // ---- Library actions ----
  const toggleLike = useCallback(
    (track: Track) => {
      const wasLiked = likedRef.current.some((t) => t.id === track.id);
      setLiked((prev) =>
        prev.some((t) => t.id === track.id)
          ? prev.filter((t) => t.id !== track.id)
          : [track, ...prev],
      );
      showToast(wasLiked ? 'Removed from Liked Songs' : 'Added to Liked Songs');
    },
    [showToast],
  );

  const addToQueue = useCallback(
    (track: Track) => {
      const q = queueRef.current;
      if (q.length === 0) {
        playIndex([track], 0);
        return;
      }
      const next = [...q];
      next.splice(indexRef.current + 1, 0, track);
      setQueue(next);
      showToast(`Added \u201c${track.title}\u201d to queue`);
    },
    [playIndex, showToast],
  );

  const removeFromQueue = useCallback(
    (hint: number, track?: Track) => {
      const q = queueRef.current;
      let i = hint;
      if (track) {
        const found = q.findIndex((t) => t.id === track.id);
        if (found < 0) return;
        i = found;
      }
      if (i < 0 || i >= q.length) return;
      if (i === indexRef.current) {
        if (q.length <= 1) {
          wantsPlayRef.current = false;
          switchingTrackRef.current = false;
          player.pause();
          seekingUiRef.current = false;
          seekHoldRef.current = null;
          pendingAudioSeekRef.current = null;
          currentRef.current = null;
          currentTimeRef.current = 0;
          durationRef.current = 0;
          setQueue([]);
          setIndex(0);
          setIsPlaying(false);
          setCurrentTime(0);
          setDuration(0);
          return;
        }
        const nextList = q.filter((_, idx) => idx !== i);
        const nextIdx = i >= nextList.length ? 0 : i;
        playIndex(nextList, nextIdx);
        return;
      }
      setQueue(q.filter((_, idx) => idx !== i));
      if (i < indexRef.current) setIndex((prev) => Math.max(0, prev - 1));
    },
    [player, playIndex],
  );

  const moveInQueue = useCallback((track: Track, direction: -1 | 1) => {
    const q = queueRef.current;
    const from = q.findIndex((item) => item.id === track.id);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= q.length) return;
    const next = [...q];
    [next[from], next[to]] = [next[to], next[from]];
    const currentIndex = indexRef.current;
    let nextIndex = currentIndex;
    if (currentIndex === from) nextIndex = to;
    else if (from < currentIndex && to >= currentIndex) nextIndex -= 1;
    else if (from > currentIndex && to <= currentIndex) nextIndex += 1;
    queueRef.current = next;
    indexRef.current = nextIndex;
    setQueue(next);
    setIndex(nextIndex);
  }, []);

  // ---- Offline downloads ----
  const downloadTrack = useCallback(
    async (track: Track) => {
      if (offlineMetaRef.current[track.id]) {
        showToast('Already downloaded');
        return;
      }
      if (downloadingRef.current[track.id] !== undefined) return;
      if (!navigator.onLine) {
        showToast('You are offline. Connect to the internet to download songs.');
        return;
      }

      setDownloading((prev) => ({ ...prev, [track.id]: 0 }));
      showToast(`Downloading \u201c${track.title}\u201d\u2026`);

      try {
        const res = await fetch(`/api/audio?id=${encodeURIComponent(track.videoId)}`);
        if (!res.ok) {
          let message = 'Download failed. The song may not be available.';
          try {
            const data = (await res.json()) as { error?: string };
            if (data?.error) message = data.error;
          } catch {
            // ignore non-JSON error body
          }
          throw new Error(message);
        }

        const mime = res.headers.get('Content-Type') || 'audio/mp4';
        const total = Number(res.headers.get('Content-Length') || 0);
        let blob: Blob;

        if (res.body) {
          const reader = res.body.getReader();
          const chunks: Uint8Array[] = [];
          let received = 0;
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              chunks.push(value);
              received += value.length;
              if (total > 0) {
                const progress = Math.min(0.99, received / total);
                setDownloading((prev) => ({ ...prev, [track.id]: progress }));
              }
            }
          }
          blob = new Blob(chunks as BlobPart[], { type: mime });
        } else {
          blob = await res.blob();
        }

        if (blob.size === 0) throw new Error('The downloaded audio file was empty.');

        const thumbnail = await fetchThumbnailDataUrl(track.videoId);
        const savedAt = Date.now();
        const meta: OfflineTrackMeta = {
          id: track.id,
          track: { ...track, localThumbnail: thumbnail },
          mime: blob.type || mime,
          size: blob.size,
          savedAt,
          thumbnail,
        };

        await saveOfflineTrack({ ...meta, blob });
        offlineMetaRef.current = { ...offlineMetaRef.current, [track.id]: meta };
        setOfflineMeta((prev) => ({ ...prev, [track.id]: meta }));
        showToast(`\u201c${track.title}\u201d is ready offline`);

        // If this song is playing through YouTube right now, switch to the local copy
        // so playback can continue offline.
        const cur = currentRef.current;
        if (cur && cur.id === track.id) {
          const wasPlaying = isPlayingRef.current;
          const pos = player.getTime();
          await loadTrackIntoEngine(cur, wasPlaying, pos);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Download failed. Please try again.';
        showToast(msg);
      } finally {
        setDownloading((prev) => {
          const next = { ...prev };
          delete next[track.id];
          return next;
        });
      }
    },
    [showToast, loadTrackIntoEngine, player],
  );

  const removeDownload = useCallback(
    async (track: Track) => {
      const wasCurrentLocal =
        engineModeRef.current === 'local' && localVideoIdRef.current === track.videoId;
      if (wasCurrentLocal) {
        audioElRef.current?.pause();
        engineModeRef.current = 'yt';
        localVideoIdRef.current = null;
        localUrlRef.current = null;
        setIsPlaying(false);
      }
      try {
        await deleteOfflineTrack(track.id);
      } catch {
        // ignore storage errors; still remove from the UI state
      }
      revokeOfflineUrl(track.id, localObjectUrlsRef.current);
      if (wasCurrentLocal && audioElRef.current) {
        audioElRef.current.removeAttribute('src');
        audioElRef.current.load();
      }
      const nextMeta = { ...offlineMetaRef.current };
      delete nextMeta[track.id];
      offlineMetaRef.current = nextMeta;
      setOfflineMeta((prev) => {
        const next = { ...prev };
        delete next[track.id];
        return next;
      });
      showToast(`Removed \u201c${track.title}\u201d from downloads`);
    },
    [showToast],
  );

  // ---- Navigation helpers ----
  const openSearch = useCallback((query: string) => {
    setSearchSeed({ query, ts: Date.now() });
    setView('search');
  }, []);

  const setLyricsForTrack = useCallback((trackId: string, result: LyricsResult) => {
    setLyricsOverrides((prev) => ({ ...prev, [trackId]: result }));
    if (currentRef.current?.id === trackId) setLyrics(result);
  }, []);

  const toggleMute = useCallback(() => setMuted((m) => !m), []);

  const changeVolume = useCallback((v: number) => {
    setVolume(clamp(v, 0, 1));
    if (v > 0) setMuted(false);
  }, []);

  const cycleRepeat = useCallback(() => {
    setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'));
  }, []);

  // ---- Persistence ----
  useEffect(() => saveJson(STORAGE_KEYS.liked, liked), [liked]);
  useEffect(() => saveJson(STORAGE_KEYS.recent, recent), [recent]);
  useEffect(() => saveJson(STORAGE_KEYS.lyricsOverride, lyricsOverrides), [lyricsOverrides]);
  useEffect(() => {
    saveJson(STORAGE_KEYS.player, {
      queue,
      index,
      volume,
      shuffle,
      repeat,
      position: currentTimeRef.current,
    } satisfies StoredPlayer);
  }, [queue, index, volume, shuffle, repeat]);

  // Persist the playhead periodically. Browsers may suspend the page before React
  // gets a final visibility/page lifecycle event, so pagehide is only a last chance.
  const lastPositionSaveRef = useRef(0);
  useEffect(() => {
    if (!current || !Number.isFinite(currentTime)) return;
    const now = Date.now();
    if (now - lastPositionSaveRef.current < 5000) return;
    lastPositionSaveRef.current = now;
    saveJson(STORAGE_KEYS.player, {
      queue: queueRef.current,
      index: indexRef.current,
      volume: volumeRef.current,
      shuffle: shuffleRef.current,
      repeat: repeatRef.current,
      position: currentTime,
    } satisfies StoredPlayer);
  }, [current?.id, currentTime]);

  // ---- Keyboard shortcuts (Space, arrows, M) ----
  const actionsRef = useRef({ togglePlay, seekTo, toggleMute });
  actionsRef.current = { togglePlay, seekTo, toggleMute };

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const session = navigator.mediaSession;
    const bind = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        session.setActionHandler(action, handler);
      } catch {
        // Ignore media actions that this browser does not support.
      }
    };

    bind('play', () => {
      wantsPlayRef.current = true;
      if (!isPlayingRef.current) actionsRef.current.togglePlay();
    });
    bind('pause', () => {
      wantsPlayRef.current = false;
      if (isPlayingRef.current) actionsRef.current.togglePlay();
    });
    bind('previoustrack', () => prevTrack());
    bind('nexttrack', () => nextTrack());
    bind('seekbackward', (details) =>
      actionsRef.current.seekTo(player.getTime() - (details.seekOffset ?? 10)),
    );
    bind('seekforward', (details) =>
      actionsRef.current.seekTo(player.getTime() + (details.seekOffset ?? 10)),
    );
    bind('seekto', (details) => {
      if (typeof details.seekTime === 'number') actionsRef.current.seekTo(details.seekTime);
    });

    return () => {
      bind('play', null);
      bind('pause', null);
      bind('previoustrack', null);
      bind('nexttrack', null);
      bind('seekbackward', null);
      bind('seekforward', null);
      bind('seekto', null);
    };
  }, [nextTrack, player, prevTrack]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const session = navigator.mediaSession;
    if (current && typeof MediaMetadata !== 'undefined') {
      session.metadata = new MediaMetadata({
        title: current.title,
        artist: current.artist,
        album:
          lyrics.status !== 'idle' && lyrics.status !== 'loading' && lyrics.status !== 'none' &&
          'albumName' in lyrics
            ? lyrics.albumName
            : undefined,
        artwork: [
          {
            src: current.localThumbnail ?? `https://i.ytimg.com/vi/${current.videoId}/hqdefault.jpg`,
            sizes: '512x512',
          },
        ],
      });
    } else {
      session.metadata = null;
    }
    session.playbackState = isPlaying ? 'playing' : current ? 'paused' : 'none';
  }, [current?.id, current?.title, current?.artist, current?.videoId, current?.localThumbnail, lyrics, isPlaying]);

  useEffect(() => {
    if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState || duration <= 0)
      return;
    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: 1,
        position: clamp(currentTime, 0, duration),
      });
    } catch {
      // Ignore invalid or unavailable position updates.
    }
  }, [currentTime, duration]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const role = el?.getAttribute('role');
      if (e.code === 'Space') {
        if (tag === 'BUTTON' || role === 'slider' || role === 'button' || tag === 'A') return;
        e.preventDefault();
        actionsRef.current.togglePlay();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        if (role === 'slider' || !currentRef.current) return;
        e.preventDefault();
        const delta = e.key === 'ArrowRight' ? 5 : -5;
        actionsRef.current.seekTo(Math.max(0, player.getTime() + delta));
      } else if (e.key === 'm' || e.key === 'M') {
        actionsRef.current.toggleMute();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [player]);

  // ---- Derived values ----
  const likedIds = useMemo(() => new Set(liked.map((t) => t.id)), [liked]);

  const offlineList = useMemo(
    () => Object.values(offlineMeta).sort((a, b) => b.savedAt - a.savedAt),
    [offlineMeta],
  );
  const offlineIds = useMemo(() => new Set(offlineList.map((m) => m.id)), [offlineList]);
  const offlineTracks = useMemo<Track[]>(
    () =>
      offlineList.map((m) => ({
        ...m.track,
        ...(m.thumbnail ? { localThumbnail: m.thumbnail } : {}),
      })),
    [offlineList],
  );

  const decorate = useCallback(
    (list: Track[]) =>
      list.map((t) => {
        const thumb = offlineMeta[t.id]?.thumbnail;
        return thumb ? { ...t, localThumbnail: thumb } : t;
      }),
    [offlineMeta],
  );

  const visibleLiked = useMemo(
    () => decorate(isOnline ? liked : liked.filter((t) => offlineIds.has(t.id))),
    [decorate, isOnline, liked, offlineIds],
  );
  const visibleRecent = useMemo(
    () => decorate(isOnline ? recent : recent.filter((t) => offlineIds.has(t.id))),
    [decorate, isOnline, recent, offlineIds],
  );
  const visibleQueue = useMemo(
    () => decorate(isOnline ? queue : queue.filter((t) => offlineIds.has(t.id))),
    [decorate, isOnline, queue, offlineIds],
  );
  const displayCurrent = useMemo(
    () => (current ? decorate([current])[0] : null),
    [current, decorate],
  );

  const currentLiked = current ? likedIds.has(current.id) : false;
  const currentDownloaded = current ? offlineIds.has(current.id) : false;
  const currentDownloadProgress =
    current && downloading[current.id] !== undefined ? downloading[current.id] : null;

  const handleToggleDownload = useCallback(
    (track: Track) => {
      if (offlineMetaRef.current[track.id]) void removeDownload(track);
      else void downloadTrack(track);
    },
    [downloadTrack, removeDownload],
  );

  const listActions = {
    currentTrackId: current?.id ?? null,
    isPlaying,
    likedIds,
    offlineIds,
    downloading,
    offline: !isOnline,
    onPlayTrack: playTrack,
    onPlayList: playIndex,
    onAddToQueue: addToQueue,
    onToggleLike: toggleLike,
    onDownload: (t: Track) => void downloadTrack(t),
    onRemoveDownload: (t: Track) => void removeDownload(t),
    onRemoveFromQueue: removeFromQueue,
    onMoveInQueue: moveInQueue,
    onGoHome: () => setView('home'),
    onGoSearch: () => setView('search'),
  };

  return (
    <div className={cx('app', asideOpen && 'with-aside')}>
      <Sidebar
        view={view}
        onNavigate={setView}
        likedCount={isOnline ? liked.length : visibleLiked.length}
        recentCount={isOnline ? recent.length : visibleRecent.length}
        queueCount={isOnline ? queue.length : visibleQueue.length}
        offline={!isOnline}
      />

      <main className="main panel">
        {view === 'home' && (
          <HomeView
            recent={visibleRecent}
            offline={!isOnline}
            offlineTracks={offlineTracks}
            onPlayTrack={playTrack}
            onOpenSearch={openSearch}
            onNavigate={(v) => setView(v)}
          />
        )}
        {view === 'search' && (
          <SearchView
            seed={searchSeed}
            currentTrackId={current?.id ?? null}
            isPlaying={isPlaying}
            offline={!isOnline}
            offlineTracks={offlineTracks}
            offlineIds={offlineIds}
            downloading={downloading}
            onPlayTrack={playTrack}
            onAddToQueue={addToQueue}
            onDownload={(t) => void downloadTrack(t)}
          />
        )}
        {view === 'liked' && <TrackListView kind="liked" tracks={visibleLiked} {...listActions} />}
        {view === 'recent' && <TrackListView kind="recent" tracks={visibleRecent} {...listActions} />}
        {view === 'queue' && <TrackListView kind="queue" tracks={visibleQueue} {...listActions} />}
      </main>

      <NowPlaying
        track={displayCurrent}
        lyrics={lyrics}
        currentTime={currentTime}
        duration={duration}
        isPlaying={isPlaying}
        liked={currentLiked}
        isOpen={asideOpen}
        onTogglePlay={togglePlay}
        onNext={nextTrack}
        onPrev={prevTrack}
        onClose={() => setAsideOpen(false)}
        onSeekTime={seekTo}
        onToggleLike={toggleLike}
        onSetLyrics={setLyricsForTrack}
        onRetryLyrics={() => setRetryNonce((n) => n + 1)}
      />

      <PlayerBar
        track={displayCurrent}
        isPlaying={isPlaying}
        currentTime={currentTime}
        duration={duration}
        volume={volume}
        muted={muted}
        shuffle={shuffle}
        repeat={repeat}
        liked={currentLiked}
        downloaded={currentDownloaded}
        downloadProgress={currentDownloadProgress}
        nowPlayingOpen={asideOpen}
        queueCount={queue.length}
        onToggleDownload={() => {
          if (current) handleToggleDownload(current);
        }}
        onTogglePlay={togglePlay}
        onNext={nextTrack}
        onPrev={prevTrack}
        onSeek={seekTo}
        onSeekPreview={previewSeek}
        onVolumeChange={changeVolume}
        onToggleMute={toggleMute}
        onToggleShuffle={() => setShuffle((s) => !s)}
        onCycleRepeat={cycleRepeat}
        onToggleLike={() => current && toggleLike(current)}
        onToggleNowPlaying={() => setAsideOpen((o) => !o)}
        onOpenQueue={() => setView('queue')}
      />

      {/* Hidden YouTube IFrame player used when direct audio streaming is unavailable */}
      <div className="yt-hidden" aria-hidden="true">
        <div id={YT_PLAYER_HOST_ID} />
      </div>

      {/* Audio element streams online tracks and plays downloaded tracks offline. */}
      <audio
        ref={audioElRef}
        preload="auto"
        playsInline
        onEnded={() => {
          if (engineModeRef.current !== 'yt' && localVideoIdRef.current === currentRef.current?.videoId) {
            endedRef.current();
          }
        }}
        onPlay={() => {
          if (engineModeRef.current !== 'yt') {
            switchingTrackRef.current = false;
            wantsPlayRef.current = true;
            setIsPlaying(true);
          }
        }}
        onPause={(event) => {
          const el = event.currentTarget;
          if (
            engineModeRef.current !== 'yt' &&
            el.paused &&
            !el.ended &&
            !switchingTrackRef.current &&
            !document.hidden
          ) {
            wantsPlayRef.current = false;
            setIsPlaying(false);
          }
        }}
        onLoadedMetadata={(event) => {
          if (engineModeRef.current === 'yt') return;
          const el = event.currentTarget;
          if (!localVideoIdRef.current || localVideoIdRef.current !== currentRef.current?.videoId) {
            return;
          }
          if (Number.isFinite(el.duration) && el.duration > 0) {
            durationRef.current = el.duration;
            setDuration(el.duration);
          }
          const pending = pendingAudioSeekRef.current;
          if (pending && pending.videoId === localVideoIdRef.current) {
            pendingAudioSeekRef.current = null;
            try {
              el.currentTime = pending.time;
            } catch {
              // ignore
            }
          }
        }}
        onDurationChange={(event) => {
          if (engineModeRef.current === 'yt') return;
          const el = event.currentTarget;
          if (!localVideoIdRef.current || localVideoIdRef.current !== currentRef.current?.videoId) {
            return;
          }
          if (Number.isFinite(el.duration) && el.duration > 0) {
            durationRef.current = el.duration;
            setDuration(el.duration);
          }
        }}
        onSeeked={(event) => {
          if (engineModeRef.current === 'yt') return;
          const el = event.currentTarget;
          if (!localVideoIdRef.current || localVideoIdRef.current !== currentRef.current?.videoId) {
            return;
          }
          syncEngineTime(el.currentTime, false);
        }}
        onTimeUpdate={(event) => {
          if (engineModeRef.current === 'yt') return;
          const el = event.currentTarget;
          if (!localVideoIdRef.current || localVideoIdRef.current !== currentRef.current?.videoId) {
            return;
          }
          syncEngineTime(el.currentTime, el.seeking);
          if (Number.isFinite(el.duration) && el.duration > 0) {
            durationRef.current = el.duration;
            setDuration(el.duration);
          }
        }}
        onError={() => {
          const mode = engineModeRef.current;
          if (mode === 'stream' && localVideoIdRef.current && isOnlineRef.current) {
            const videoId = localVideoIdRef.current;
            const shouldPlay = wantsPlayRef.current || isPlayingRef.current;
            const resumeAt =
              pendingAudioSeekRef.current?.videoId === videoId
                ? pendingAudioSeekRef.current.time
                : currentTimeRef.current;
            pendingAudioSeekRef.current = null;
            engineModeRef.current = 'yt';
            localVideoIdRef.current = null;
            localUrlRef.current = null;
            if (!shouldPlay) switchingTrackRef.current = false;
            try {
              ytPlayerRef.current.load(videoId, shouldPlay, resumeAt);
            } catch {
              switchingTrackRef.current = false;
            }
            return;
          }
          if (
            mode === 'local' &&
            localVideoIdRef.current &&
            audioElRef.current?.getAttribute('src')
          ) {
            switchingTrackRef.current = false;
            wantsPlayRef.current = false;
            setIsPlaying(false);
            showToast('Could not play the downloaded file.');
          }
        }}
      />

      {toast && (
        <div className="toast" key={toast.id} role="status" aria-live="polite">
          {toast.text}
        </div>
      )}
    </div>
  );
}
