import type { StrengthItem, StrengthSession } from '@openrun/engine';
import { strengthItemText, whyTexts } from '../lib/session';
import { useUnit } from '../lib/unit';

export function StrengthBlock({
  session,
  items,
}: {
  session: StrengthSession;
  items: readonly StrengthItem[];
}) {
  const unit = useUnit();
  return (
    <section>
      <p className="label">
        Strength · {session.type} · {session.intensity} · {session.minutes} min
      </p>
      {whyTexts(session, unit).map((text) => (
        <p key={text} className="body">
          {text}
        </p>
      ))}
      <ul className="checklist">
        <li className="body">Warm up: 5 min easy cardio and leg swings.</li>
        {items.map((item) => (
          <li key={item.exerciseId} className="body">
            {strengthItemText(item)}
          </li>
        ))}
      </ul>
    </section>
  );
}
