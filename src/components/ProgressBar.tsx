import { useCallback, useRef, useState } from 'react';
import { clamp, cx } from '../lib/format';

type Props = {
  value: number;
  max: number;
  onSeek: (value: number) => void;
  onSeekPreview?: (value: number) => void;
  ariaLabel: string;
  className?: string;
  disabled?: boolean;
  /** Keyboard arrow step (in value units) */
  keyStep?: number;
};

/**
 * Custom slider used for both the seek bar and volume. Supports click, drag,
 * touch (pointer events) and keyboard arrows.
 */
export function ProgressBar({
  value,
  max,
  onSeek,
  onSeekPreview,
  ariaLabel,
  className,
  disabled,
  keyStep,
}: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const [dragValue, setDragValue] = useState<number | null>(null);

  const safeMax = max > 0 ? max : 0;
  const shown = draggingRef.current && dragValue !== null ? dragValue : value;
  const ratio = safeMax > 0 ? clamp(shown / safeMax, 0, 1) : 0;
  const interactive = !disabled && safeMax > 0;

  const valueFromEvent = useCallback(
    (clientX: number): number => {
      const el = trackRef.current;
      if (!el || safeMax <= 0) return 0;
      const rect = el.getBoundingClientRect();
      const r = rect.width > 0 ? clamp((clientX - rect.left) / rect.width, 0, 1) : 0;
      return r * safeMax;
    },
    [safeMax],
  );

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactive) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = true;
    const v = valueFromEvent(e.clientX);
    setDragValue(v);
    if (onSeekPreview) onSeekPreview(v);
    else onSeek(v);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const v = valueFromEvent(e.clientX);
    setDragValue(v);
    if (onSeekPreview) onSeekPreview(v);
    else onSeek(v);
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const v = valueFromEvent(e.clientX);
    draggingRef.current = false;
    setDragValue(null);
    onSeek(v);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!interactive) return;
    const step = keyStep ?? Math.max(1, safeMax * 0.05);
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      onSeek(clamp(value + step, 0, safeMax));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      onSeek(clamp(value - step, 0, safeMax));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onSeek(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onSeek(safeMax);
    }
  };

  return (
    <div
      ref={trackRef}
      className={cx('progress', !interactive && 'is-disabled', draggingRef.current && 'is-dragging', className)}
      role="slider"
      tabIndex={interactive ? 0 : -1}
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={Math.round(safeMax * 10) / 10}
      aria-valuenow={Math.round(shown * 10) / 10}
      aria-disabled={!interactive}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={onKeyDown}
    >
      <div className="progress-track">
        <div className="progress-fill" style={{ width: `${ratio * 100}%` }} />
        <div className="progress-thumb" style={{ left: `${ratio * 100}%` }} />
      </div>
    </div>
  );
}
