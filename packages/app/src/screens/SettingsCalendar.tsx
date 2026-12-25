import { useId } from 'react';
import type { IsoDate } from '@plansays/engine';
import { BackLink } from '../components/BackLink';
import { Group } from '../components/ui/Group';
import { Icon } from '../components/ui/Icon';
import { PageHeader } from '../components/ui/PageHeader';
import { SwitchRow } from '../components/ui/Switch';
import type { CalendarSwitch } from '../lib/calendar/useCalendarSync';
import { toHash } from '../lib/route';
import { useText } from '../lib/text';

export function SettingsCalendar({
  date,
  calendar,
  connected,
}: {
  date: IsoDate;
  calendar: CalendarSwitch;
  connected: boolean; // to a server
}) {
  const { calendar: words, shared } = useText();
  const noteId = useId();
  const { on, state, removeFailed, notKept, unread } = calendar;
  // Just readable again, the update is on its way
  const standing =
    state === 'unreadable' ? (unread ? words.unreadable[unread] : words.on) : words[state];
  const problems = [
    removeFailed && words.removeFailed[removeFailed],
    notKept && words.notKept[notKept],
  ].filter((problem) => problem !== undefined);
  const what = !on && connected ? `${standing} ${words.orServerLink}` : standing;
  return (
    <div className="settings">
      <PageHeader
        back={
          <BackLink className="icon-button" href={toHash({ name: 'settings' }, date)}>
            <Icon name="back" />
          </BackLink>
        }
        title={shared.place.calendar}
      />
      <Group note={problems.length > 0 ? problems.join(' ') : what} noteId={noteId} noteLive>
        <SwitchRow
          title={words.switch}
          describedBy={noteId}
          on={on}
          onChange={on ? calendar.turnOff : () => void calendar.turnOn()}
        />
      </Group>
    </div>
  );
}
