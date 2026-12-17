import type { DayTarget, SplashView } from './splash';

const DIM = 0.28;
// The middle of the straight's slanted end, as a part of its width
const SLANT = 0.064;

const PANEL = '.today .effort-panel.on-fill';

const canAnimate = 'animate' in Element.prototype;

// The filled panel of the day on Today, when at least half of it is on the screen
export function dayTarget(): DayTarget | undefined {
  const panel = document.querySelector(PANEL);
  if (!panel) return undefined;
  const rect = panel.getBoundingClientRect();
  const width = Math.min(rect.right, innerWidth) - Math.max(rect.left, 0);
  const height = Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0);
  if (width <= 0 || height <= 0 || width * height < (rect.width * rect.height) / 2)
    return undefined;
  const { backgroundColor, borderTopLeftRadius } = getComputedStyle(panel);
  return { colour: backgroundColor, rect, radius: parseFloat(borderTopLeftRadius) };
}

// Draws the end of the loading screen in #splash. The curves are those of the approved design
export function splashView(): SplashView | undefined {
  const splash = document.getElementById('splash');
  if (!splash) return undefined;
  const removed = new AbortController();
  const animations: Animation[] = [];

  // Keeps its last frame, until remove() cancels it
  const play = (
    el: Element,
    keyframes: PropertyIndexedKeyframes,
    options: KeyframeAnimationOptions,
  ) => {
    const animation = el.animate(keyframes, { fill: 'both', ...options });
    animations.push(animation);
    return animation;
  };

  const part = (name: string) => {
    const el = splash.querySelector<SVGElement>(`[data-part="${name}"]`);
    if (!el) throw new Error(`The logo has no ${name}`);
    return el;
  };

  const state = () => {
    const value = splash.dataset.state;
    return value === 'still' || value === 'laps' ? value : 'hidden';
  };

  const fadeOut = (duration: number) =>
    play(splash, { opacity: [1, 0] }, { duration, easing: 'ease' }).finished;

  const fillTrack = async () => {
    // From what it is now: already dim after laps
    for (const name of ['track', 'straight']) play(part(name), { opacity: DIM }, { duration: 240 });
    const solid = part('solid');
    play(solid, { opacity: [1, 1] }, { duration: 0 });
    await play(
      solid,
      { strokeDashoffset: ['108', '18.3'] },
      { duration: 600, easing: 'cubic-bezier(0.4, 0, 0.8, 0.8)' },
    ).finished;
    // The round end of the solid line does not fill the track's slanted one
    play(part('track'), { opacity: [1, 1] }, { duration: 0 });
    play(solid, { opacity: [0, 0] }, { duration: 0 });
  };

  const fillStraight = async (colour: string | undefined) => {
    const straight = part('colour');
    if (colour !== undefined) straight.style.fill = colour;
    play(straight, { opacity: [1, 1] }, { duration: 0 });
    // Full after 220 ms, then 40 ms still before the growth. Not with endDelay: when nothing else moves,
    // WebKit never finishes such an animation. The corners are in units of the drawing
    const full = 'inset(0 0% 0 0 round 0 6.1px 6.1px 0)';
    await play(
      straight,
      {
        clipPath: ['inset(0 100% 0 0 round 0 6.1px 6.1px 0)', full, full],
        offset: [0, 220 / 260, 1],
        easing: ['cubic-bezier(0.2, 0.5, 0.4, 1)', 'linear'],
      },
      { duration: 260 },
    ).finished;
  };

  // A block in the place of the panel, at first cut to the straight
  const grow = async (colour: string, { rect, radius }: DayTarget) => {
    const from = part('straight').getBoundingClientRect();
    const insets = [
      from.top - rect.top,
      rect.right - from.right,
      rect.bottom - from.bottom,
      from.left + from.width * SLANT - rect.left,
    ];
    const block = document.createElement('div');
    block.dataset.part = 'block';
    Object.assign(block.style, {
      position: 'fixed',
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      background: colour,
      // The straight can be outside the panel
      boxShadow: `0 0 0 100vmax ${colour}`,
    });
    splash.append(block);

    const logo = document.getElementById('splash-logo');
    if (!logo) throw new Error('There is no logo');
    // Apart from each other, as the block is in #splash too and must not fade with it. The logo goes
    // first, so it does not show through the words
    play(logo, { opacity: [1, 0] }, { duration: 270, easing: 'ease' });
    // The block takes the place of the straight
    for (const name of ['colour', 'straight'])
      play(part(name), { opacity: 0 }, { duration: 45, easing: 'ease' });
    play(splash, { backgroundColor: 'transparent' }, { duration: 360, easing: 'ease' });
    const clipPath = [
      `inset(${insets.map((px) => `${px}px`).join(' ')} round 11px)`,
      `inset(0px 0px 0px 0px round ${radius}px)`,
    ];
    // The panel grows with the block, so its words do not show around it
    for (const el of [block, document.querySelector(PANEL)])
      if (el) play(el, { clipPath }, { duration: 360, easing: 'cubic-bezier(0.3, 0, 0.1, 1)' });
    // Brings in the words of the panel under it
    await play(block, { opacity: [1, 0] }, { delay: 170, duration: 280, easing: 'ease' }).finished;
  };

  return {
    state,
    async lapEnd() {
      if (state() !== 'laps') return;
      const light = part('light');
      await new Promise<void>((resolve) =>
        light.addEventListener('animationiteration', () => resolve(), {
          once: true,
          signal: removed.signal,
        }),
      );
      light.style.animation = 'none';
      light.style.opacity = '0';
    },
    async finalLap(target) {
      if (!canAnimate) return;
      await fillTrack();
      const colour = target()?.colour;
      await fillStraight(colour);
      const day = target();
      if (colour !== undefined && day) await grow(colour, day);
      else await fadeOut(360);
    },
    async fade() {
      if (canAnimate) await fadeOut(150);
    },
    remove() {
      removed.abort();
      animations.forEach((animation) => animation.cancel());
      splash.remove();
    },
  };
}
