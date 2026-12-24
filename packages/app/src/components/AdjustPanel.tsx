import type { FC } from 'react';
import { unbroken } from '@plansays/text';
import { useText } from '../lib/text';
import { Button } from './ui/Button';
import { Icon } from './ui/Icon';
import { Panel } from './ui/Panel';
import { Row } from './ui/Row';

export const AdjustPanel: FC<{
  onEase: () => void;
  onAway: () => void;
  onMore: () => void;
}> = ({ onEase, onAway, onMore }) => {
  const {
    adjust: { option },
    plan: { adjustPanel: words },
  } = useText();
  return (
    <Panel title={words.title} label={words.title}>
      <p className="adjust-sub">{unbroken(words.sub)}</p>
      <div className="adjust-buttons">
        <Button kind="quiet" onClick={onEase}>
          <Icon name="heart" size={20} />
          {option.ease.title}
        </Button>
        <Button kind="quiet" onClick={onAway}>
          <Icon name="away" size={20} />
          {option.away.title}
        </Button>
      </div>
      <Row title={words.more} ownWords onClick={onMore} />
    </Panel>
  );
};
