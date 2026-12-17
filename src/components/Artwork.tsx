import { useEffect, useMemo, useState } from 'react';
import { Music2 } from 'lucide-react';
import { thumbUrl } from '../lib/youtube';
import { cx } from '../lib/format';

type Props = {
  videoId?: string;
  alt: string;
  className?: string;
  /** Inline data URL for downloaded tracks (works offline). */
  localSrc?: string;
};

/**
 * Album-art style thumbnail. Uses the locally saved cover when the song is downloaded,
 * otherwise starts with YouTube's always-present 16:9 `mqdefault` image and falls back
 * to `hqdefault`, then to a music-note placeholder if everything fails.
 */
export function Artwork({ videoId, alt, className, localSrc }: Props) {
  const remote = useMemo(() => (videoId ? thumbUrl(videoId, 'mq') : null), [videoId]);
  const initial = localSrc ?? remote;
  const [src, setSrc] = useState<string | null>(initial);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setSrc(localSrc ?? remote);
    setFailed(false);
  }, [localSrc, remote]);

  if (!videoId || failed || !src) {
    return (
      <div className={cx('artwork artwork-fallback', className)} aria-label={alt} role="img">
        <Music2 size={28} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      className={cx('artwork', className)}
      loading="lazy"
      draggable={false}
      onError={() => {
        if (localSrc && src === localSrc && remote) {
          setSrc(remote);
          return;
        }
        const fallback = thumbUrl(videoId, 'hq');
        if (src === fallback) setFailed(true);
        else setSrc(fallback);
      }}
    />
  );
}
