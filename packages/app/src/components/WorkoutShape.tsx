import { useId } from 'react';
import { EFFORT_NAMES } from '../lib/session';
import type { ShapeBar } from '@openrun/engine';

const HEIGHTS = { micro: 12, row: 20, hero: 64 } as const;
const WIDTH = 300;
const STRENGTH_WIDTH = 120;

function label(bars: readonly ShapeBar[]): string {
  const names = [...new Set(bars.map((b) => EFFORT_NAMES[b.effort].toLowerCase()))];
  return `Effort shape: ${names.join(', ')}`;
}

export function WorkoutShape({
  bars,
  size,
}: {
  bars: readonly ShapeBar[] | 'strength' | 'unplanned';
  size: keyof typeof HEIGHTS;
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
    const barHeight = (height * 2) / 5;
    return (
      <svg {...common} aria-label="No planned session">
        <rect
          x={0}
          y={height - barHeight}
          width={WIDTH}
          height={barHeight}
          fill="var(--ink-3)"
          opacity={0.5}
        />
      </svg>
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
