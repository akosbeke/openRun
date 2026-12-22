import { useLayoutEffect, useRef, useState } from 'react';
import type { PaceSession } from '@openrun/engine';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';

export type Paced = PaceSession & { reps: NonNullable<PaceSession['reps']> };

const COLUMN_W = 64;
const PAD = 8; // room for a mark clamped to the edge
const PLOT_H = 160;
const LABELS_H = 36;
// The plot spans 1.5 band widths either side of the band
const MARGIN_BANDS = 1.5;
const SPAN_BANDS = 1 + 2 * MARGIN_BANDS;
const BAND_TOP = PAD + (MARGIN_BANDS / SPAN_BANDS) * PLOT_H;
const BAND_H = PLOT_H / SPAN_BANDS;

export const hasPaceData = (s: PaceSession): s is Paced => s.reps !== undefined;

// Faster is up; the session's own band maps onto the fixed strip
function yOf(kph: number, minKph: number, maxKph: number): number {
  const width = maxKph - minKph;
  if (!(width > 0)) throw new Error(`Empty pace band ${minKph}–${maxKph} km/h`);
  const top = maxKph + MARGIN_BANDS * width;
  const y = ((top - kph) / (SPAN_BANDS * width)) * PLOT_H;
  return PAD + Math.min(PLOT_H, Math.max(0, y));
}

const effortLevel = (rpe: number) => Math.min(5, Math.max(1, Math.ceil(rpe / 2)));

function Column({ session, x }: { session: Paced; x: number }) {
  const unit = useUnit();
  const { format } = useText();
  const speed = (kph: number) => format.speedNumber(kph, unit);
  const withUnit = (speeds: string) => format.measure(speeds, format.speedUnit(unit));
  const { fastestKph, slowestKph, bands } = session.reps;
  const minKph = Math.min(...bands.map((b) => b.minKph));
  const maxKph = Math.max(...bands.map((b) => b.maxKph));
  const cx = x + COLUMN_W / 2;
  const { effort } = session;
  const fill = effort === undefined ? 'var(--ink-2)' : `var(--effort-${effortLevel(effort)})`;
  const effortText = effort === undefined ? 'no effort' : `effort ${effort}`;
  const date = format.date(session.date, 'short');
  const speeds =
    fastestKph === slowestKph ? speed(fastestKph) : `${speed(slowestKph)}–${speed(fastestKph)}`;
  const label = `${date}, ${effortText}: ${withUnit(speeds)} against ${withUnit(`${speed(minKph)}–${speed(maxKph)}`)}`;
  const top = yOf(fastestKph, minKph, maxKph);
  const bottom = yOf(slowestKph, minKph, maxKph);
  return (
    <g data-testid="pace-column" role="img" aria-label={label}>
      {fastestKph === slowestKph ? (
        <circle data-testid="pace-dot" cx={cx} cy={top} r={5} fill={fill} />
      ) : (
        <rect
          data-testid="pace-bar"
          x={cx - 4}
          y={top - 4}
          width={8}
          height={bottom - top + 8}
          rx={4}
          fill={fill}
        />
      )}
      <text className="pace-chart-text" x={cx} y={PAD + PLOT_H + 20} textAnchor="middle">
        {date}
      </text>
      {effort !== undefined && (
        <text className="pace-chart-text" x={cx} y={PAD + PLOT_H + 36} textAnchor="middle">
          {effortText}
        </text>
      )}
    </g>
  );
}

export function PaceChart({ sessions }: { sessions: readonly Paced[] }) {
  const width = sessions.length * COLUMN_W;
  const scroller = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  // Opens on the newest session, at the right end
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, []);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setScrolls(el.scrollWidth > el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    // Safari gives a part that scrolls no stop of its own for the keyboard
    <div
      className="pace-chart"
      ref={scroller}
      role="group"
      aria-label="Rep speeds against the target band"
      tabIndex={scrolls ? 0 : undefined}
    >
      <svg width={width} height={2 * PAD + PLOT_H + LABELS_H} role="presentation">
        <rect className="pace-chart-band" x={0} y={BAND_TOP} width={width} height={BAND_H} />
        {sessions.map((s, i) => (
          <Column key={s.sessionId} session={s} x={i * COLUMN_W} />
        ))}
      </svg>
    </div>
  );
}
