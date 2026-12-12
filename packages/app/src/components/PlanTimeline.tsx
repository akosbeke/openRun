import { logFor } from '@openrun/engine';
import type { Plan, Week } from '@openrun/engine';
import { raceSession } from '../lib/dates';
import { PHASE_NAMES } from '../lib/session';

const WIDTH = 390;
const HEIGHT = 176;
const LABEL_H = 20;
const FLAG_H = 28;
const BAR_MAX = HEIGHT - LABEL_H - FLAG_H;
const LABEL_CHAR_W = 6.6;

// The full name when it fits the band, else its initial, else nothing.
function phaseLabel(name: string, width: number): string | undefined {
  const full = name.toUpperCase();
  return [full, full.charAt(0)].find((l) => l.length * LABEL_CHAR_W + 8 <= width);
}

function volumeOf(plan: Plan): (w: Week) => number {
  // A plan can switch from time to distance (run/walk lead-in), so distance is used only when every week has it.
  const byDistance = plan.weeks.every((w) => w.plannedDistanceM !== undefined);
  return (w) => (byDistance ? (w.plannedDistanceM ?? 0) : w.plannedDurationS);
}

// The share of a week's runs that were done, drawn as ink filling the bar from the bottom
function doneShare(plan: Plan, week: Week): number {
  const runs = week.sessions.filter((s) => s.kind === 'run');
  const done = runs.filter((s) => logFor(plan, s.id)?.status === 'done');
  return runs.length === 0 ? 0 : done.length / runs.length;
}

function describe(plan: Plan, hasRace: boolean): string {
  const phases = plan.phases.map(({ name, startWeek, endWeek }) =>
    startWeek === endWeek
      ? `${PHASE_NAMES[name]} week ${startWeek}`
      : `${PHASE_NAMES[name]} weeks ${startWeek} to ${endWeek}`,
  );
  return `Weekly volume. ${phases.join(', ')}.${hasRace ? ' Race at the end.' : ''}`;
}

// Pole up from the race week's bar, pennant pointing inwards so it never leaves the chart.
function Flag({ x, y }: { x: number; y: number }) {
  return (
    <g fill="var(--ink)" stroke="var(--ink)" strokeWidth={1.5}>
      <line x1={x} y1={y} x2={x} y2={y - 24} />
      <polygon points={`${x},${y - 24} ${x - 12},${y - 20} ${x},${y - 16}`} />
    </g>
  );
}

export function PlanTimeline({
  plan,
  current,
  onWeek,
}: {
  plan: Plan;
  current: number | undefined;
  onWeek: (index: number) => void;
}) {
  const count = plan.weeks.length;
  const slot = WIDTH / count;
  const pad = slot * 0.18;
  const volume = volumeOf(plan);
  const max = Math.max(...plan.weeks.map(volume));
  const barTop = (w: Week) => HEIGHT - (volume(w) / max) * BAR_MAX;
  const hasRace = raceSession(plan) !== undefined;
  const last = plan.weeks[count - 1];

  return (
    <div className="timeline">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        width="100%"
        role="img"
        aria-label={describe(plan, hasRace)}
        style={{ display: 'block' }}
      >
        {plan.phases.map(({ name, startWeek, endWeek }, i) => {
          const x = (startWeek - 1) * slot + 1;
          const width = (endWeek - startWeek + 1) * slot - 2;
          const label = phaseLabel(PHASE_NAMES[name], width);
          return (
            <g key={name + startWeek}>
              <rect
                x={x}
                y={0}
                width={width}
                height={HEIGHT}
                rx={4}
                fill="var(--line)"
                fillOpacity={i % 2 === 0 ? 0.5 : 1}
              />
              {label && (
                <text x={x + 6} y={14} className="timeline-phase">
                  {label}
                  {label.length === 1 && <title>{PHASE_NAMES[name]}</title>}
                </text>
              )}
            </g>
          );
        })}
        {plan.weeks.map((w, i) => {
          const share = doneShare(plan, w);
          return (
            <g key={w.index} className="timeline-week" onClick={() => onWeek(w.index)}>
              <rect x={i * slot} y={0} width={slot} height={HEIGHT} fill="transparent" />
              <rect
                x={i * slot + pad}
                y={barTop(w)}
                width={slot - 2 * pad}
                height={HEIGHT - barTop(w)}
                fill={w.index === current ? 'var(--surface)' : 'none'}
                stroke="var(--ink)"
                strokeWidth={w.index === current ? 2.5 : 1.5}
              />
              {share > 0 && (
                <rect
                  className="timeline-done"
                  x={i * slot + pad}
                  y={HEIGHT - (HEIGHT - barTop(w)) * share}
                  width={slot - 2 * pad}
                  height={(HEIGHT - barTop(w)) * share}
                  fill="var(--ink)"
                />
              )}
            </g>
          );
        })}
        {hasRace && last && <Flag x={WIDTH - slot / 2} y={barTop(last)} />}
      </svg>
      <div
        className="timeline-weeks"
        role="group"
        aria-label="Weeks"
        style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
      >
        {plan.weeks.map((w) => (
          <button
            key={w.index}
            type="button"
            aria-label={`Week ${w.index}`}
            aria-current={w.index === current ? 'true' : undefined}
            onClick={() => onWeek(w.index)}
          >
            {w.index}
          </button>
        ))}
      </div>
    </div>
  );
}
