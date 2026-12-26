import type { Locator } from '@playwright/test';
import {
  chooseKind,
  cont,
  createPlan,
  createRacePlan,
  expectNoSidewaysScroll,
  expectStep,
  expectStill,
  expectToday,
  fitness,
  frames,
  isoDaysFromToday,
  openFromPlan,
  pickDays,
  pickWeek,
  raceStep,
  scrollY,
  start,
  strengthOff,
  style,
  tab,
  week,
  weekDays,
  you,
} from './helpers';
import { expect, test } from './test';

test.describe('plan setup from empty storage', () => {
  test('race plan reaches Today', async ({ page }) => {
    await chooseKind(page, 'Train for a race');
    await raceStep(page);
    await you(page);
    await week(page);
    await fitness(page);
    await start(page);
    await expectStep(page, 'strength');
    // Checklist strength with a lifting day, to cover the optional branch
    await page.getByRole('button', { name: /^Checklist/ }).click();
    await page.getByRole('button', { name: /^Gym/ }).click();
    await pickDays(page, 'Days you can lift', ['Monday', 'Wednesday']);
    await cont(page);
    await style(page);
    await expectStep(page, 'preview');
    await expect(page.getByRole('heading', { level: 1, name: /Spring 10K/ })).toBeVisible();
    await createPlan(page);
    await expectToday(page);
  });

  test('start running plan reaches Today', async ({ page }) => {
    await chooseKind(page, 'Start running');
    await expectStep(page, 'you');
    await you(page);
    await week(page);
    await expectStep(page, 'runWalk');
    await page.getByRole('button', { name: /^Not yet/ }).click();
    await cont(page);
    await start(page);
    await strengthOff(page);
    await style(page);
    await createPlan(page);
    await expectToday(page);
  });

  test('base plan reaches Today', async ({ page }) => {
    await chooseKind(page, 'Build a base');
    await expectStep(page, 'base');
    await page.getByRole('button', { name: /^12 weeks/ }).click();
    await cont(page);
    await you(page);
    await week(page);
    await fitness(page);
    await start(page);
    await strengthOff(page);
    await style(page);
    await createPlan(page);
    await expectToday(page);
  });

  test('recovery plan reaches Today', async ({ page }) => {
    await chooseKind(page, 'Recover');
    await expectStep(page, 'recovery');
    await page.getByRole('button', { name: /^Half marathon/ }).click();
    await page.getByLabel('Race date').fill(isoDaysFromToday(-3));
    await cont(page);
    await you(page);
    await week(page);
    await fitness(page);
    await start(page);
    await strengthOff(page);
    await style(page);
    await createPlan(page);
    await expectToday(page);
  });
});

test.describe('navigation', () => {
  test('Back from the new plan does not return to setup', async ({ page }) => {
    await createRacePlan(page);
    await page.goBack();
    await expect(page).not.toHaveURL(/#\/setup/);
  });

  test('reload on the week step keeps the step and the answers', async ({ page }) => {
    await chooseKind(page, 'Train for a race');
    await raceStep(page);
    await you(page);
    await expectStep(page, 'week');
    await pickDays(page, 'Days you can run', ['Tuesday', 'Thursday', 'Saturday', 'Sunday']);
    await pickDays(page, 'Long run day', ['Sunday']);

    await page.reload();

    await expectStep(page, 'week');
    await expect(
      page
        .getByRole('group', { name: 'Days you can run' })
        .getByRole('button', { name: 'Tuesday' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(
      page.getByRole('group', { name: 'Long run day' }).getByRole('button', { name: 'Sunday' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Continue' })).toBeEnabled();
  });

  test('browser Back from fitness returns to week', async ({ page }) => {
    await chooseKind(page, 'Train for a race');
    await raceStep(page);
    await you(page);
    await week(page);
    await expectStep(page, 'fitness');

    await page.goBack();

    await expectStep(page, 'week');
  });

  test('deep link to the preview with empty storage lands on the kind step', async ({ page }) => {
    await page.goto('/#/setup/preview');
    await expectStep(page, 'kind');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText("What's next?");
  });

  test('deep link to a later step with a partial draft lands on the first incomplete step', async ({
    page,
  }) => {
    await chooseKind(page, 'Train for a race');
    await raceStep(page);
    await expectStep(page, 'you');

    await page.goto('/#/setup/style');
    await page.reload();

    await expectStep(page, 'you');
  });

  test('switching kind after answering race questions still reaches Today', async ({ page }) => {
    await chooseKind(page, 'Train for a race');
    await raceStep(page);
    await expectStep(page, 'you');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expectStep(page, 'race');
    await expectStill(page);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expectStep(page, 'kind');
    await page.getByRole('button', { name: /^Start running/ }).click();
    await cont(page);
    await you(page);
    await week(page);
    await page.getByRole('button', { name: /^Not yet/ }).click();
    await cont(page);
    await start(page);
    await strengthOff(page);
    await style(page);
    await createPlan(page);
    await expectToday(page);
  });
});

test.describe('start step', () => {
  test('a race date too close leaves every start option disabled and Continue off', async ({
    page,
  }) => {
    await chooseKind(page, 'Train for a race');
    await page.getByLabel('Date', { exact: true }).fill(isoDaysFromToday(2));
    await page
      .getByRole('group', { name: 'Distance' })
      .getByRole('button', { name: 'Marathon' })
      .click();
    await page.getByRole('group', { name: 'Course' }).getByRole('button', { name: 'Flat' }).click();
    await cont(page);
    await you(page);
    await week(page);
    await fitness(page);

    await expectStep(page, 'start');
    const options = page.getByRole('group', { name: 'Start date' }).getByRole('button');
    await expect(options).toHaveCount(3);
    for (const option of await options.all()) {
      await expect(option).toBeDisabled();
      await expect(option).toContainText('Pick a later race date');
    }
    await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
    await expect(page.getByRole('link', { name: 'Change the race date' })).toBeVisible();
  });
});

test.describe('strength step', () => {
  test('the session lengths fit between the margins on a narrow phone', async ({ page }) => {
    await chooseKind(page, 'Start running');
    await you(page);
    await week(page);
    await page.getByRole('button', { name: /^Not yet/ }).click();
    await cont(page);
    await start(page);
    await page.getByRole('button', { name: /^Checklist/ }).click();
    const lengths = page.getByRole('group', { name: 'Session length' });
    for (const width of [375, 360]) {
      await page.setViewportSize({ width, height: 780 });
      const group = await lengths.boundingBox();
      const last = await lengths.getByRole('button').last().boundingBox();
      if (!group || !last) throw new Error('The session lengths are not on screen');
      expect(last.x + last.width).toBeLessThanOrEqual(group.x + group.width + 0.5);
      expect(last.height).toBe(44);
    }
  });
});

test.describe('on a short phone', () => {
  test('the last answer scrolls clear of Continue', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    const expectClear = async (last: Locator) => {
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const answer = await last.boundingBox();
      const button = await page.getByRole('button', { name: 'Continue' }).boundingBox();
      if (!answer || !button) throw new Error('The end of the step is not on screen');
      // The fade above the button is 24 high
      expect(answer.y + answer.height).toBeLessThanOrEqual(button.y - 24);
      await expectNoSidewaysScroll(page);
    };
    await chooseKind(page, 'Train for a race');
    await expectClear(page.getByText("Your target for race day. Paces don't change."));
    await raceStep(page);
    await expectClear(
      page.getByRole('group', { name: 'Injuries in the last year' }).getByRole('button').last(),
    );
    await you(page);
    await week(page);
    await fitness(page);
    await start(page);
    await page.getByRole('button', { name: /^Checklist/ }).click();
    await expectClear(page.getByRole('button', { name: /^On separate days/ }));
  });
});

test.describe('preview', () => {
  for (const unit of ['km', 'miles'] as const)
    test(`a long race name fits the preview at 375 px, in ${unit}`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await chooseKind(page, 'Train for a race', unit);
      await raceStep(page, 'Internationaler Spreewald-Marathon Lübben');
      await you(page);
      await week(page);
      await fitness(page, unit);
      await start(page);
      await strengthOff(page);
      await style(page);
      for (const name of [
        'Internationaler Spreewald-Marathon Lübben',
        'Spreewaldmarathonlauf'.repeat(2).slice(0, 40),
      ]) {
        await page.goto('/#/setup/race');
        await page.getByLabel('Name').fill(name);
        await page.goto('/#/setup/preview');
        const title = page.getByRole('heading', { level: 1, name });
        await expect(title).toBeVisible();
        await expectNoSidewaysScroll(page);
        expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
        const row = page.getByRole('list', { name: 'Built from' }).getByRole('link').first();
        await expect(row).toContainText(name);
        expect(await row.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      }
    });
});

test.describe('fitness step', () => {
  test('a time typed with a colon is accepted', async ({ page }) => {
    await chooseKind(page, 'Train for a race');
    await raceStep(page);
    await you(page);
    await week(page);
    await expectStep(page, 'fitness');
    const time = page.getByLabel('Time', { exact: true });
    await time.pressSequentially('52:00');
    await expect(time).toHaveValue('52:00');
    await expect(page.getByText('Write the time as 52:00 or 1:45:30.')).toBeHidden();
  });

  test('the empty hints are there for a screen reader and take no room', async ({ page }) => {
    await chooseKind(page, 'Train for a race');
    await raceStep(page);
    await you(page);
    await week(page);
    await expectStep(page, 'fitness');
    const hints = page.locator('p').and(page.getByRole('status'));
    // For the time, the date, the weekly volume and the longest run
    await expect(hints).toHaveText(['', '', '', '']);
    const [before, after] = await hints.evaluateAll((all) => {
      const parents = all.map((hint) => hint.parentElement);
      const heights = () => parents.map((parent) => parent?.offsetHeight);
      const withHints = heights();
      all.forEach((hint) => hint.remove());
      return [withHints, heights()];
    });
    expect(before).toEqual(after);
  });
});

test.describe('New plan over an existing plan', () => {
  test('Create asks to start a new plan, and Today then shows it', async ({ page }) => {
    await createRacePlan(page);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    await page.goto('/#/plan');
    await expect(page.getByText(/^Spring 10K,/)).toBeVisible();
    await page.getByRole('button', { name: 'New plan' }).click();
    await expectStep(page, 'kind');

    await page.getByRole('button', { name: /^Build a base/ }).click();
    await cont(page);
    await page.getByRole('button', { name: /^12 weeks/ }).click();
    await cont(page);
    // Answers from the old plan carry over, so only the dates are asked again
    await you(page);
    await week(page);
    await fitness(page);
    await start(page);
    await strengthOff(page);
    await style(page);
    await expectStep(page, 'preview');

    await createPlan(page);
    await expect(page.getByRole('dialog', { name: 'Start a new plan?' })).toContainText(
      'Your current plan will be kept under Past plans as abandoned.',
    );
    await page.getByRole('button', { name: 'Start new plan' }).click();

    await expectToday(page);
    // Setup leaves no steps behind
    await page.goBack();
    await expect(page).toHaveURL(/#\/today/);
    await page.goto('/#/plan');
    await expect(page.getByText(/^Base plan, \d+ weeks/)).toBeVisible();
  });

  test('a double tap on Create plan leaves the question open and the old plan in place', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await createRacePlan(page);
    await page.goto('/#/plan');
    await page.getByRole('button', { name: 'New plan' }).click();
    await page.getByRole('button', { name: /^Build a base/ }).click();
    await cont(page);
    await page.getByRole('button', { name: /^12 weeks/ }).click();
    await cont(page);
    await you(page);
    await week(page);
    await fitness(page);
    await start(page);
    await strengthOff(page);
    await style(page);
    await expectStep(page, 'preview');
    const planId = () =>
      page.evaluate(() => JSON.parse(localStorage.getItem('plansays.plan') ?? '{}').currentId);
    const before = await planId();

    const create = await page.getByRole('button', { name: 'Create plan' }).boundingBox();
    if (!create) throw new Error('Create plan is not on screen');
    const at = [create.x + create.width * 0.35, create.y + create.height / 2] as const;
    await page.mouse.click(...at);
    await page.waitForTimeout(200);
    // The second click of a double one; click() with a count of 2 would send both
    await page.mouse.down({ clickCount: 2 });
    await page.mouse.up({ clickCount: 2 });
    // The plan would be replaced, and Today opened, a moment later
    await frames(page, 10);

    const confirm = page
      .getByRole('dialog', { name: 'Start a new plan?' })
      .getByRole('button', { name: 'Start new plan' });
    await expect(confirm).toBeVisible();
    // The second tap was on this button
    expect(
      await confirm.evaluate((el, [x, y]) => el.contains(document.elementFromPoint(x, y)), at),
    ).toBe(true);
    await expectStep(page, 'preview');
    expect(await planId()).toBe(before);
  });

  for (const transitions of [true, false]) {
    test(`a double tap on Continue or Back goes one step, ${transitions ? 'with' : 'without'} view transitions`, async ({
      page,
    }) => {
      if (!transitions)
        await page.addInitScript(() => {
          Reflect.deleteProperty(Document.prototype, 'startViewTransition');
        });
      await createRacePlan(page);
      await page.goto('/#/plan');
      await page.getByRole('button', { name: 'New plan' }).click();
      await expectStep(page, 'kind');
      await expectStill(page);
      // Each press takes 60 ms, so the taps are about 120 ms apart
      const tapTwice = async (name: string) => {
        await page.getByRole('button', { name, exact: true }).dblclick({ delay: 60 });
        await expectStill(page);
      };
      const title = (name: string) => page.getByRole('heading', { level: 1, name });
      await tapTwice('Continue');
      await expect(title('Which race?')).toBeVisible();
      await expectStep(page, 'race');

      await page.getByLabel('Date', { exact: true }).fill(isoDaysFromToday(84));
      await tapTwice('Continue');
      // Answered by the old plan, so its own Continue would take the second tap
      await expect(title('How do you run now?')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Continue' })).toBeEnabled();
      await expectStep(page, 'you');

      await tapTwice('Back');
      await expect(title('Which race?')).toBeVisible();
      // A second step back would come a moment later
      await frames(page, 10);
      await expectStep(page, 'race');
    });
  }

  test('Close from the run/walk step returns to the plan with the old plan intact', async ({
    page,
  }) => {
    await createRacePlan(page);
    await page.goto('/#/plan');
    await page.getByRole('button', { name: 'New plan' }).click();
    await page.getByRole('button', { name: /^Start running/ }).click();
    await cont(page);
    await you(page);
    await week(page);
    await expectStep(page, 'runWalk');

    await page.getByRole('button', { name: 'Close' }).click();

    await expect(page).toHaveURL(/#\/plan/);
    await expect(page.getByText(/^Spring 10K,/)).toBeVisible();
    // Back goes where it went from Plan before setup opened, past the steps
    await page.goBack();
    await expect(page).toHaveURL(/#\/today/);
  });

  for (const name of ['New plan', 'Set up next plan']) {
    test(`Close goes back to Your plans after ${name}`, async ({ page }) => {
      await createRacePlan(page);
      await tab(page, 'Plan').click();
      await expectStill(page);
      await openFromPlan(page, 'Your plans');
      const title = page.getByRole('heading', { level: 1 });
      await page.getByRole('button', { name }).click();
      await expectStep(page, 'kind');
      await expectStill(page);
      await cont(page);
      await expectStill(page);

      await page.getByRole('button', { name: 'Close' }).click();
      await expect(title).toHaveText('Your plans');
      await expect(title).toBeFocused();

      // Forward starts setup again, without the answers
      await page.goForward();
      await expectStep(page, 'kind');
      await page.getByRole('button', { name: 'Close' }).click();
      await expect(title).toHaveText('Your plans');

      // Plan is behind it once
      await page.goBack();
      await expect(title).toHaveText('Plan');
      await expect(page).toHaveURL(/#\/plan/);
      expect(await page.evaluate(() => history.state.index)).toBe(0);
    });
  }

  test('Close goes back to the week and the place on Plan, also after a reload in setup', async ({
    page,
  }) => {
    await createRacePlan(page);
    await tab(page, 'Plan').click();
    await expectStill(page);
    await pickWeek(page, 8);
    const newPlan = page.getByRole('button', { name: 'New plan' });
    const open = async () => {
      await newPlan.scrollIntoViewIfNeeded();
      const before = await scrollY(page);
      expect(before).toBeGreaterThan(300);
      await newPlan.click();
      await expectStep(page, 'kind');
      await expectStill(page);
      await cont(page);
      await expectStill(page);
      return before;
    };

    const before = await open();
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(weekDays(page)).toHaveAccessibleName('Week 8 days');
    await expect.poll(async () => Math.abs((await scrollY(page)) - before)).toBeLessThanOrEqual(5);

    await open();
    await page.reload();
    await expectStep(page, 'race');
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(newPlan).toBeVisible();
    expect(await page.evaluate(() => history.state.index)).toBe(0);
  });

  for (const { name, width, height } of [
    { name: 'a phone', width: 375, height: 812 },
    { name: 'a wide screen', width: 1280, height: 800 },
  ])
    test(`a second click on Close hits nothing on Plan on ${name}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await createRacePlan(page);
      await page.goto('/#/plan');
      await page.getByRole('button', { name: 'New plan' }).click();
      await expectStill(page);
      const box = await page.getByRole('button', { name: 'Close' }).boundingBox();
      if (!box) throw new Error('Setup has no Close');
      await page.getByRole('button', { name: 'Close' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Plan' })).toBeVisible();
      await expectStill(page);
      await page.evaluate(() => window.scrollTo(0, 0));
      const hit = await page.evaluate(({ x, y, width, height }) => {
        const corners = [0, 0.5, 1].flatMap((h) => [0, 0.5, 1].map((v) => [h, v] as const));
        return corners.some(([h, v]) =>
          document.elementFromPoint(x + h * width, y + v * height)?.closest('a, button'),
        );
      }, box);
      expect(hit).toBe(false);
    });
});
