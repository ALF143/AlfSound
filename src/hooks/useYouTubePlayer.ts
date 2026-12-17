import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadYouTubeApi } from '../lib/youtube';

/* eslint-disable @typescript-eslint/no-explicit-any */

export const YT_PLAYER_HOST_ID = 'yt-player-host';

export type YouTubePlayerApi = {
  load: (videoId: string, autoplay?: boolean) => void;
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
  const pendingRef = useRef<{ videoId: string; autoplay: boolean } | null>(null);
  const pendingPlayRef = useRef<boolean | null>(null);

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
                  if (pending.autoplay) p.playVideo();
                } else {
                  currentVideoRef.current = pending.videoId;
                  if (pending.autoplay) p.loadVideoById({ videoId: pending.videoId, startSeconds: 0 });
                  else p.cueVideoById({ videoId: pending.videoId, startSeconds: 0 });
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

  const load = useCallback((videoId: string, autoplay = true) => {
    const p = playerRef.current;
    if (!p || !readyRef.current) {
      pendingRef.current = { videoId, autoplay };
      return;
    }
    if (currentVideoRef.current === videoId) {
      try {
        p.seekTo(0, true);
        if (autoplay) p.playVideo();
        else p.pauseVideo();
      } catch {
        // ignore
      }
      return;
    }
    currentVideoRef.current = videoId;
    try {
      if (autoplay) p.loadVideoById({ videoId, startSeconds: 0 });
      else p.cueVideoById({ videoId, startSeconds: 0 });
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
    const p = playerRef.current;
    if (!p || !readyRef.current) return;
    try {
      p.seekTo(Math.max(0, seconds), true);
    } catch {
      // ignore
    }
  }, []);

  const getTime = useCallback(() => {
    try {
      const t = playerRef.current?.getCurrentTime?.();
      return typeof t === 'number' && Number.isFinite(t) ? t : 0;
    } catch {
      return 0;
    }
  }, []);

  const getDuration = useCallback(() => {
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

  const getVideoId = useCallback(() => currentVideoRef.current, []);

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
