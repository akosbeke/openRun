import type { Style } from '@openrun/engine';

export const VOLUMES: readonly { value: Style['volume']; label: string; detail: string }[] = [
  { value: 'steady', label: 'Steady', detail: 'Stays close to what you run now.' },
  {
    value: 'progressive',
    label: 'Progressive',
    detail: 'Grows towards race day, with easier weeks between.',
  },
];

export const DIFFICULTIES: readonly {
  value: Style['difficulty'];
  label: string;
  detail: string;
}[] = [
  { value: 'comfortable', label: 'Comfortable', detail: 'Gentler sessions, more easy running.' },
  { value: 'balanced', label: 'Balanced', detail: 'About one hard session a week.' },
  {
    value: 'challenging',
    label: 'Challenging',
    detail: 'Two hard sessions every other week.',
  },
];
