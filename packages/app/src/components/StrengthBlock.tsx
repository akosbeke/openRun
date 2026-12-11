import type { StrengthSession } from '@openrun/engine';
import { whyTexts } from '../lib/session';

export function StrengthBlock({ session }: { session: StrengthSession }) {
  return (
    <section>
      <p className="label">
        Strength · {session.type} · {session.intensity}
      </p>
      {whyTexts(session).map((text) => (
        <p key={text} className="body">
          {text}
        </p>
      ))}
      <ul className="checklist">
        {session.checklist.map((item, i) => (
          <li key={i} className="body">
            {item}
          </li>
        ))}
      </ul>
    </section>
  );
}
