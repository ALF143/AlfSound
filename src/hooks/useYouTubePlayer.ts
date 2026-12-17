import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadYouTubeApi } from '../lib/youtube';

/* eslint-disable @typescript-eslint/no-explicit-any */

export const YT_PLAYER_HOST_ID = 'yt-player-host';

export type YouTubePlayerApi = {
  load: (videoId: string, autoplay?: boolean, startSeconds?: number) => void;
  play: () => void;
  pause: () => void;
  seek: (seconds: number) => void;
  setVolume: (volume0to100: number) => void;
  setMuted: (muted: boolean) => void;
  getTime: () => number;
  getDuration: () => number;
  getState: () => number;
  getVideoId: () => string | null;
};

type Events = {
  onEnded: () => void;
  onError: (code: number) => void;
  onStateChange?: (state: number) => void;
};

/**
 * Wraps the official YouTube IFrame Player API. The player itself is visually hidden
 * (we only use it for audio + timing); official embeds are the most reliable and
 * policy-friendly way to play YouTube content inside a web app.
 */
export function useYouTubePlayer(events: Events): { ready: boolean; api: YouTubePlayerApi } {
  const [ready, setReady] = useState(false);
  const playerRef = useRef<any>(null);
  const readyRef = useRef(false);
  const currentVideoRef = useRef<string | null>(null);
  const pendingRef = useRef<{ videoId: string; autoplay: boolean; startSeconds: number } | null>(null);
  const pendingPlayRef = useRef<boolean | null>(null);
  const switchingRef = useRef<{ videoId: string; startSeconds: number; until: number } | null>(null);

  const eventsRef = useRef(events);
  eventsRef.current = events;

  useEffect(() => {
    let cancelled = false;
    loadYouTubeApi()
      .then((YT) => {
        if (cancelled) return;
        const host = document.getElementById(YT_PLAYER_HOST_ID);
        if (!host) return;
        playerRef.current = new YT.Player(YT_PLAYER_HOST_ID, {
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 0,
            controls: 0,
            disablekb: 1,
            playsinline: 1,
            modestbranding: 1,
            rel: 0,
            iv_load_policy: 3,
            fs: 0,
            origin: window.location.origin,
          },
          events: {
            onReady: () => {
              if (cancelled) return;
              readyRef.current = true;
              setReady(true);
              const pending = pendingRef.current;
              pendingRef.current = null;
              if (pending) {
                const p = playerRef.current;
                if (!p) return;
                if (currentVideoRef.current === pending.videoId) {
                  if (pending.startSeconds > 0) p.seekTo(pending.startSeconds, true);
                  if (pending.autoplay) p.playVideo();
                } else {
                  currentVideoRef.current = pending.videoId;
                  switchingRef.current = {
                    videoId: pending.videoId,
                    startSeconds: pending.startSeconds,
                    until: performance.now() + 3000,
                  };
                  if (pending.autoplay) {
                    p.loadVideoById({ videoId: pending.videoId, startSeconds: pending.startSeconds });
                  } else {
                    p.cueVideoById({ videoId: pending.videoId, startSeconds: pending.startSeconds });
                  }
                }
              }
              if (pendingPlayRef.current !== null) {
                const shouldPlay = pendingPlayRef.current;
                pendingPlayRef.current = null;
                if (shouldPlay) playerRef.current?.playVideo();
                else playerRef.current?.pauseVideo();
              }
            },
            onStateChange: (e: any) => {
              if (cancelled) return;
              const sw = switchingRef.current;
              if (sw && (e.data === 1 || e.data === 5)) {
                try {
                  const loadedId = playerRef.current?.getVideoData?.()?.video_id;
                  const t = playerRef.current?.getCurrentTime?.();
                  if (
                    loadedId === sw.videoId ||
                    (typeof t === 'number' && Math.abs(t - sw.startSeconds) < 3)
                  ) {
                    switchingRef.current = null;
                  }
                } catch {
                  // ignore
                }
              }
              eventsRef.current.onStateChange?.(e.data);
              if (e.data === 0) eventsRef.current.onEnded();
            },
            onError: (e: any) => {
              if (cancelled) return;
              eventsRef.current.onError(e.data);
            },
          },
        });
      })
      .catch(() => {
        // API failed to load — the player simply stays unavailable; App shows a toast on play.
      });

    return () => {
      cancelled = true;
      readyRef.current = false;
      try {
        playerRef.current?.destroy?.();
      } catch {
        // ignore
      }
      playerRef.current = null;
    };
  }, []);

  const load = useCallback((videoId: string, autoplay = true, startSeconds = 0) => {
    const start = Math.max(0, startSeconds);
    const p = playerRef.current;
    if (!p || !readyRef.current) {
      pendingRef.current = { videoId, autoplay, startSeconds: start };
      return;
    }
    if (currentVideoRef.current === videoId) {
      try {
        p.seekTo(start, true);
        if (autoplay) p.playVideo();
        else p.pauseVideo();
      } catch {
        // ignore
      }
      return;
    }
    currentVideoRef.current = videoId;
    switchingRef.current = { videoId, startSeconds: start, until: performance.now() + 3000 };
    try {
      if (autoplay) p.loadVideoById({ videoId, startSeconds: start });
      else p.cueVideoById({ videoId, startSeconds: start });
    } catch {
      // ignore
    }
  }, []);

  const play = useCallback(() => {
    const p = playerRef.current;
    if (!p || !readyRef.current) {
      pendingPlayRef.current = true;
      return;
    }
    try {
      p.playVideo();
    } catch {
      // ignore
    }
  }, []);

  const pause = useCallback(() => {
    const p = playerRef.current;
    if (!p || !readyRef.current) {
      pendingPlayRef.current = false;
      return;
    }
    try {
      p.pauseVideo();
    } catch {
      // ignore
    }
  }, []);

  const seek = useCallback((seconds: number) => {
    const target = Math.max(0, seconds);
    if (pendingRef.current) {
      pendingRef.current.startSeconds = target;
    }
    if (switchingRef.current) {
      switchingRef.current.startSeconds = target;
      switchingRef.current.until = performance.now() + 3000;
    }
    const p = playerRef.current;
    if (!p || !readyRef.current) return;
    try {
      p.seekTo(target, true);
    } catch {
      // ignore
    }
  }, []);

  const getTime = useCallback(() => {
    const sw = switchingRef.current;
    if (sw) {
      if (performance.now() >= sw.until) {
        switchingRef.current = null;
      } else {
        try {
          const loadedId = playerRef.current?.getVideoData?.()?.video_id;
          const st = playerRef.current?.getPlayerState?.();
          if (loadedId && loadedId !== sw.videoId) return sw.startSeconds;
          if (!loadedId && st !== 1 && st !== 2) return sw.startSeconds;
        } catch {
          return sw.startSeconds;
        }
      }
    }
    try {
      const t = playerRef.current?.getCurrentTime?.();
      return typeof t === 'number' && Number.isFinite(t) ? t : 0;
    } catch {
      return 0;
    }
  }, []);

  const getDuration = useCallback(() => {
    const sw = switchingRef.current;
    if (sw && performance.now() < sw.until) {
      try {
        const loadedId = playerRef.current?.getVideoData?.()?.video_id;
        if (loadedId && loadedId !== sw.videoId) return 0;
      } catch {
        return 0;
      }
    }
    try {
      const d = playerRef.current?.getDuration?.();
      return typeof d === 'number' && Number.isFinite(d) ? d : 0;
    } catch {
      return 0;
    }
  }, []);

  const getState = useCallback(() => {
    try {
      return typeof playerRef.current?.getPlayerState === 'function'
        ? playerRef.current.getPlayerState()
        : -1;
    } catch {
      return -1;
    }
  }, []);

  const getVideoId = useCallback(
    () => currentVideoRef.current ?? pendingRef.current?.videoId ?? null,
    [],
  );

  const setVolume = useCallback((volume0to100: number) => {
    const p = playerRef.current;
    if (!p || !readyRef.current) return;
    try {
      p.setVolume(Math.max(0, Math.min(100, volume0to100)));
    } catch {
      // ignore
    }
  }, []);

  const setMuted = useCallback((muted: boolean) => {
    const p = playerRef.current;
    if (!p || !readyRef.current) return;
    try {
      if (muted) p.mute();
      else p.unMute();
    } catch {
      // ignore
    }
  }, []);

  const api = useMemo<YouTubePlayerApi>(
    () => ({ load, play, pause, seek, setVolume, setMuted, getTime, getDuration, getState, getVideoId }),
    [load, play, pause, seek, setVolume, setMuted, getTime, getDuration, getState, getVideoId],
  );

  return { ready, api };
}
