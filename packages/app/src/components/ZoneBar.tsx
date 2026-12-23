import { unbroken } from '@plansays/text';
import { useText } from '../lib/text';

type Seconds = readonly [number, number, number, number, number];

// Whole percentages that add up to 100: the zones with the largest remainders get the rest
function wholePercents(seconds: Seconds, total: number): number[] {
  const exact = seconds.map((s) => (s / total) * 100);
  const percent = exact.map(Math.floor);
  const left = 100 - percent.reduce((a, b) => a + b, 0);
  exact
    .map((e, i) => ({ i, rest: e - Math.floor(e) }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i)
    .slice(0, left)
    .forEach(({ i }) => (percent[i] = (percent[i] as number) + 1));
  return percent;
}

export function ZoneBar({ seconds }: { seconds: Seconds }) {
  const { format, progress } = useText();
  const { zones } = progress.run;
  const total = seconds.reduce((a, b) => a + b, 0);
  if (total <= 0) return null;
  const percent = wholePercents(seconds, total);
  return (
    <>
      <div className="zone-bar" aria-hidden="true">
        {seconds.map((s, i) =>
          s > 0 ? (
            <span key={i} style={{ flexGrow: s, background: `var(--effort-${i + 1})` }} />
          ) : null,
        )}
      </div>
      <ul className="zone-list">
        {seconds.map((s, i) => (
          <li key={i}>
            <span className="zone-name">
              <span aria-hidden="true">{zones.short(i + 1)}</span>
              <span className="visually-hidden">{zones.name(i + 1)}</span>
            </span>
            <span>{format.raceTime(s)}</span>
            <span className="zone-percent">{unbroken(zones.share(percent[i] as number))}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
