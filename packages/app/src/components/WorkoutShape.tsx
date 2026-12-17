import { useId } from 'react';
import { EFFORT_NAMES } from '../lib/session';
import type { Effort, ShapeBar } from '@openrun/engine';

const HEIGHTS = { micro: 12, row: 20, panel: 80, hero: 88 } as const;
const WIDTH = 300;
const STRENGTH_WIDTH = 120;
// In a row, the gaps between more blocks than this would take the width the reps need
const ROW_BLOCKS_APART = 8;
const FILL_OPACITY: Record<Effort, number> = { 1: 0.48, 2: 0.61, 3: 0.74, 4: 0.87, 5: 1 };

function label(bars: readonly ShapeBar[]): string {
  const names = [...new Set(bars.map((b) => EFFORT_NAMES[b.effort].toLowerCase()))];
  return `Effort shape: ${names.join(', ')}`;
}

export function WorkoutShape({
  bars,
  size,
  tone = 'effort',
}: {
  bars: readonly ShapeBar[] | 'strength' | 'unplanned';
  size: keyof typeof HEIGHTS;
  // onFill: dark bars for a panel that is filled with the effort colour already
  tone?: 'effort' | 'onFill';
}) {
  const patternId = useId();
  const height = HEIGHTS[size];
  const common = {
    viewBox: `0 0 ${WIDTH} ${height}`,
    preserveAspectRatio: 'none',
    width: '100%',
    height,
    role: 'img',
    style: { display: 'block' },
  } as const;

  if (bars === 'strength') {
    return (
      <svg {...common} aria-label="Strength session">
        <defs>
          <pattern
            id={patternId}
            width="4"
            height="4"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <line x1="0" y1="0" x2="0" y2="4" stroke="var(--ink)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect
          x={0.5}
          y={height / 2 + 0.5}
          width={STRENGTH_WIDTH - 1}
          height={height / 2 - 1}
          fill={`url(#${patternId})`}
          stroke="var(--ink)"
        />
      </svg>
    );
  }

  if (bars === 'unplanned') {
    return (
      <div
        className={size === 'row' ? 'block-shape block-shape-row' : 'block-shape'}
        role="img"
        aria-label="No effort shape"
      >
        <span style={{ height: (height * 2) / 5, background: 'var(--ink-2)', opacity: 0.5 }} />
      </div>
    );
  }

  if (tone === 'onFill' || size === 'row' || size === 'panel') {
    return (
      <div
        className={size === 'row' ? 'block-shape block-shape-row' : 'block-shape'}
        style={size === 'row' && bars.length > ROW_BLOCKS_APART ? { gap: 0 } : undefined}
        role="img"
        aria-label={label(bars)}
      >
        {bars.map((b, i) => {
          const effort = b.rest ? 1 : b.effort;
          return (
            <span
              key={i}
              style={{
                flexGrow: b.weight,
                height: (height * effort) / 5,
                ...(tone === 'onFill'
                  ? { opacity: FILL_OPACITY[effort] }
                  : { background: `var(--effort-${effort})` }),
              }}
            />
          );
        })}
      </div>
    );
  }

  const total = bars.reduce((sum, b) => sum + b.weight, 0);
  let x = 0;
  return (
    <svg {...common} aria-label={label(bars)}>
      {bars.map((b, i) => {
        const width = (b.weight / total) * WIDTH;
        const barHeight = (height * (b.rest ? 1 : b.effort)) / 5;
        const rect = (
          <rect
            key={i}
            x={x}
            y={height - barHeight}
            width={width}
            height={barHeight}
            fill={`var(--effort-${b.rest ? 1 : b.effort})`}
          />
        );
        x += width;
        return rect;
      })}
    </svg>
  );
}
