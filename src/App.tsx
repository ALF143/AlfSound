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
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(() =>
    typeof stored.volume === 'number' ? clamp(stored.volume, 0, 1) : 0.8,
  );
  const [muted, setMuted] = useState(false);
  const [vocalReduction, setVocalReduction] = useState(0);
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
  const [localEngineVideoId, setLocalEngineVideoId] = useState<string | null>(null);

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

  const current = queue[index] ?? null;

  // ---- Refs that always hold the latest state (used by player event handlers) ----
  const queueRef = useRef(queue);
  const indexRef = useRef(index);
  const currentRef = useRef(current);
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
  const vocalGraphRef = useRef<{
    ctx: AudioContext;
    vocalCut: GainNode;
  } | null>(null);
  const loadTokenRef = useRef(0);
  const volumeRef = useRef(volume);
  const mutedRef = useRef(muted);
  const vocalReductionRef = useRef(vocalReduction);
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
  vocalReductionRef.current = vocalReduction;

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

  // ---- Vocal remover: stereo-preserving mid/side center-vocal elimination ----
  // Left/Right are decomposed into Mid = (L+R)/2 and Side = (L-R)/2. Center-panned
  // vocals live in Mid; at 100% (Instrumental) everything in Mid above the bass
  // region is removed while Side (panned/stereo instruments) and the bass stay.
  // Rebuilt as L' = Mid' + Side, R' = Mid' - Side. At 0% the original stereo track
  // is reconstructed exactly.
  useEffect(() => {
    const a = clamp(vocalReduction, 0, 1);
    let graph = vocalGraphRef.current;

    if (!graph) {
      if (a <= 0.001) return;
      const el = audioElRef.current;
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!el || !Ctor) return;
      try {
        const ctx = new Ctor();
        const source = ctx.createMediaElementSource(el);
        const splitter = ctx.createChannelSplitter(2);
        const merger = ctx.createChannelMerger(2);
        const makeMonoSum = () => {
          const node = ctx.createGain();
          node.channelCount = 1;
          node.channelCountMode = 'explicit';
          node.channelInterpretation = 'speakers';
          return node;
        };

        // Mid = (L + R) / 2
        const lMid = ctx.createGain();
        const rMid = ctx.createGain();
        lMid.gain.value = 0.5;
        rMid.gain.value = 0.5;
        const mid = makeMonoSum();

        // Side = (L - R) / 2
        const lSide = ctx.createGain();
        const rSide = ctx.createGain();
        lSide.gain.value = 0.5;
        rSide.gain.value = -0.5;
        const side = makeMonoSum();

        source.connect(splitter);
        splitter.connect(lMid, 0);
        splitter.connect(rMid, 1);
        lMid.connect(mid);
        rMid.connect(mid);
        splitter.connect(lSide, 0);
        splitter.connect(rSide, 1);
        lSide.connect(side);
        rSide.connect(side);

        // Mid' = Mid − a × (Mid above the bass region). A steep high-pass isolates
        // the center vocal range (everything above ~120 Hz); at 100% the whole vocal
        // band in Mid is removed while bass and Side (stereo instruments) remain.
        const midOut = makeMonoSum();
        mid.connect(midOut);
        const hp1 = ctx.createBiquadFilter();
        hp1.type = 'highpass';
        hp1.frequency.value = 120;
        hp1.Q.value = 0.707;
        const hp2 = ctx.createBiquadFilter();
        hp2.type = 'highpass';
        hp2.frequency.value = 120;
        hp2.Q.value = 0.707;
        const vocalCut = ctx.createGain();
        vocalCut.gain.value = 0;
        mid.connect(hp1);
        hp1.connect(hp2);
        hp2.connect(vocalCut);
        vocalCut.connect(midOut);

        // Rebuild stereo: L' = Mid' + Side, R' = Mid' − Side
        const negSide = ctx.createGain();
        negSide.gain.value = -1;
        midOut.connect(merger, 0, 0);
        midOut.connect(merger, 0, 1);
        side.connect(merger, 0, 0);
        side.connect(negSide);
        negSide.connect(merger, 0, 1);
        merger.connect(ctx.destination);

        graph = { ctx, vocalCut };
        vocalGraphRef.current = graph;
      } catch {
        return;
      }
    }

    const { ctx, vocalCut } = graph;
    if (a > 0.001 && ctx.state === 'suspended') void ctx.resume();
    const now = ctx.currentTime;
    vocalCut.gain.setTargetAtTime(-a, now, 0.04);
  }, [vocalReduction]);

  // ---- Playback engine: YouTube IFrame when online + local <audio> for downloads ----
  const endedRef = useRef<() => void>(() => {});
  const errorRef = useRef<(code: number) => void>(() => {});
  const stateRef = useRef<(state: number) => void>(() => {});

  const { ready: playerReady, api: ytPlayer } = useYouTubePlayer({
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
      const meta = offlineMetaRef.current[track.id];

      if (meta) {
        try {
          const url = await getOrCreateOfflineUrl(track.id, localObjectUrlsRef.current);
          if (token !== loadTokenRef.current) return;
          const el = audioElRef.current;
          if (url && el) {
            try {
              ytApi.pause();
            } catch {
              // ignore
            }
            engineModeRef.current = 'local';
            localVideoIdRef.current = track.videoId;
            setLocalEngineVideoId(track.videoId);
            const applyStart = () => {
              if (startAt && startAt > 0) {
                try {
                  el.currentTime = startAt;
                } catch {
                  // ignore
                }
              }
            };
            if (localUrlRef.current !== url) {
              el.src = url;
              localUrlRef.current = url;
              if (startAt && startAt > 0) {
                el.addEventListener('loadedmetadata', applyStart, { once: true });
              }
              el.load();
            } else {
              try {
                el.currentTime = startAt && startAt > 0 ? startAt : 0;
              } catch {
                // ignore
              }
            }
            el.volume = volumeRef.current;
            el.muted = mutedRef.current;
            if (autoplay) {
              el.play().catch(() => {
                setIsPlaying(false);
                showToast('Could not play the downloaded file.');
              });
            } else {
              el.pause();
            }
            return;
          }
        } catch {
          // Fall through to online streaming below.
        }
      }

      if (!isOnlineRef.current) {
        engineModeRef.current = 'local';
        localVideoIdRef.current = null;
        setLocalEngineVideoId(null);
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

      // Online + vocal remover engaged: play through our same-origin audio stream so
      // Web Audio can process it (the YouTube iframe cannot be routed into Web Audio).
      const streamEl = audioElRef.current;
      if (vocalReductionRef.current > 0.001 && streamEl) {
        try {
          ytApi.pause();
        } catch {
          // ignore
        }
        engineModeRef.current = 'stream';
        localVideoIdRef.current = track.videoId;
        setLocalEngineVideoId(track.videoId);
        localUrlRef.current = null;
        streamEl.src = `/api/audio?id=${encodeURIComponent(track.videoId)}`;
        if (startAt && startAt > 0) {
          streamEl.addEventListener(
            'loadedmetadata',
            () => {
              try {
                streamEl.currentTime = startAt;
              } catch {
                // ignore
              }
            },
            { once: true },
          );
        }
        streamEl.load();
        streamEl.volume = volumeRef.current;
        streamEl.muted = mutedRef.current;
        if (autoplay) {
          streamEl.play().catch(() => {
            setIsPlaying(false);
            showToast('Could not stream this song for vocal removal.');
          });
        } else {
          streamEl.pause();
        }
        return;
      }

      engineModeRef.current = 'yt';
      localVideoIdRef.current = null;
      setLocalEngineVideoId(null);
      audioElRef.current?.pause();
      ytApi.load(track.videoId, autoplay);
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
        if (engineModeRef.current !== 'yt') {
          const el = audioElRef.current;
          if (el) {
            try {
              el.currentTime = seconds;
            } catch {
              // ignore
            }
          }
        } else {
          ytPlayerRef.current.seek(seconds);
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

  // Engaging the vocal remover while streaming through YouTube switches playback to
  // the same-origin audio stream (keeping the current position) so Web Audio can work.
  useEffect(() => {
    if (vocalReduction <= 0.001) return;
    if (!isOnlineRef.current) return;
    const t = currentRef.current;
    if (!t) return;
    if (engineModeRef.current === 'yt') {
      const pos = player.getTime();
      void loadTrackIntoEngine(t, isPlayingRef.current, pos);
    }
  }, [vocalReduction, player, loadTrackIntoEngine]);

  // ---- Core playback actions ----
  const addRecent = useCallback((track: Track) => {
    setRecent((prev) => [track, ...prev.filter((t) => t.id !== track.id)].slice(0, 40));
  }, []);

  const playIndex = useCallback(
    (list: Track[], idx: number) => {
      const t = list[idx];
      if (!t) return;
      setQueue(list);
      setIndex(idx);
      setDuration(t.duration ?? 0);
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

  const seekTo = useCallback(
    (seconds: number) => {
      const d = durationRef.current;
      const target = clamp(seconds, 0, d > 0 ? d : Math.max(0, seconds));
      player.seek(target);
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
      player.pause();
      setIsPlaying(false);
      return;
    }
    if (player.getVideoId() !== t.videoId) {
      setDuration(t.duration ?? 0);
      setCurrentTime(0);
      void loadTrackIntoEngine(t, true);
    } else {
      const d = durationRef.current;
      if (d > 0 && player.getTime() >= d - 0.3) {
        player.seek(0);
        setCurrentTime(0);
      }
      player.play();
    }
    setIsPlaying(true);
    addRecent(t);
  }, [player, loadTrackIntoEngine, showToast, addRecent]);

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
      player.seek(0);
      setCurrentTime(0);
      return;
    }
    const i = indexRef.current;
    if (i > 0) playIndex(q, i - 1);
    else if (repeatRef.current === 'all') playIndex(q, q.length - 1);
    else {
      player.seek(0);
      setCurrentTime(0);
    }
  }, [player, playIndex]);

  endedRef.current = () => {
    const t = currentRef.current;
    if (!t) return;
    if (repeatRef.current === 'one') {
      player.seek(0);
      setCurrentTime(0);
      player.play();
      setIsPlaying(true);
      return;
    }
    const n = computeNextIndex(true);
    if (n !== null) {
      playIndex(queueRef.current, n);
    } else {
      setIsPlaying(false);
      setCurrentTime(0);
    }
  };

  errorRef.current = (code: number) => {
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
      setIsPlaying(true);
    } else if (state === 2 || state === 0) {
      setIsPlaying(false);
    }
    // -1 (unstarted), 3 (buffering) and 5 (cued) leave the optimistic state alone.
  };

  // ---- Player housekeeping effects ----
  // Restore the last track (cued, not autoplaying). Downloaded tracks restore even offline.
  useEffect(() => {
    if (!offlineLoaded) return;
    const t = currentRef.current;
    if (!t) return;
    const isLocal = Boolean(offlineMetaRef.current[t.id]);
    if (!isLocal && !playerReady) return;
    if (player.getVideoId() !== t.videoId) {
      void loadTrackIntoEngine(t, false);
    }
  }, [offlineLoaded, playerReady, player, loadTrackIntoEngine]);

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
      const t = player.getTime();
      setCurrentTime((prev) => (Math.abs(prev - t) >= 0.04 ? t : prev));
      const d = player.getDuration();
      if (d > 0 && Math.abs(d - durationRef.current) > 0.6) {
        setDuration(d);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [player]);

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
          player.pause();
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

        // If this song is playing through YouTube right now, switch to the local
        // copy so playback continues offline and the vocal remover can process it.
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
        setLocalEngineVideoId(null);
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
    saveJson(STORAGE_KEYS.player, { queue, index, volume, shuffle, repeat } satisfies StoredPlayer);
  }, [queue, index, volume, shuffle, repeat]);

  // ---- Keyboard shortcuts (Space, arrows, M) ----
  const actionsRef = useRef({ togglePlay, seekTo, toggleMute });
  actionsRef.current = { togglePlay, seekTo, toggleMute };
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
        downloadsCount={offlineList.length}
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
        {view === 'downloads' && (
          <TrackListView kind="downloads" tracks={offlineTracks} {...listActions} />
        )}
      </main>

      <NowPlaying
        track={displayCurrent}
        lyrics={lyrics}
        currentTime={currentTime}
        duration={duration}
        isPlaying={isPlaying}
        liked={currentLiked}
        isOpen={asideOpen}
        vocalReduction={vocalReduction}
        vocalSupported={Boolean(
          current && (isOnline || localEngineVideoId === current.videoId),
        )}
        onVocalChange={setVocalReduction}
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
        onVolumeChange={changeVolume}
        onToggleMute={toggleMute}
        onToggleShuffle={() => setShuffle((s) => !s)}
        onCycleRepeat={cycleRepeat}
        onToggleLike={() => current && toggleLike(current)}
        onToggleNowPlaying={() => setAsideOpen((o) => !o)}
        onOpenQueue={() => setView('queue')}
      />

      {/* Hidden YouTube IFrame player — the online audio engine */}
      <div className="yt-hidden" aria-hidden="true">
        <div id={YT_PLAYER_HOST_ID} />
      </div>

      {/* Local audio element used for downloaded songs (plays with no connection) */}
      <audio
        ref={audioElRef}
        preload="auto"
        onEnded={() => endedRef.current()}
        onError={() => {
          const mode = engineModeRef.current;
          if (mode === 'stream' && localVideoIdRef.current && isOnlineRef.current) {
            // Stream failed — fall back to the YouTube engine.
            const t = currentRef.current;
            if (t) {
              engineModeRef.current = 'yt';
              localVideoIdRef.current = null;
              localUrlRef.current = null;
              setLocalEngineVideoId(null);
              try {
                ytPlayerRef.current.load(t.videoId, isPlayingRef.current);
              } catch {
                // ignore
              }
            }
            return;
          }
          if (
            mode === 'local' &&
            localVideoIdRef.current &&
            audioElRef.current?.getAttribute('src')
          ) {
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
