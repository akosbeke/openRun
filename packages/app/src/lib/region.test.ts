import { vi } from 'vitest';
import { deviceRegion, readRegion } from './region';

const native = vi.hoisted(() => ({ on: false }));
const region = vi.hoisted(() => vi.fn());
vi.mock('@plansays/capacitor-watch', () => ({ AppSettings: { region } }));
vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  return { ...actual, Capacitor: { ...actual.Capacitor, isNativePlatform: () => native.on } };
});

const browser = (language: string) =>
  vi.spyOn(navigator, 'language', 'get').mockReturnValue(language);

beforeEach(() => {
  native.on = false;
  region.mockReset();
});
afterEach(() => void vi.restoreAllMocks());

describe('deviceRegion', () => {
  it('is the region setting of the phone, not of its language', async () => {
    native.on = true;
    browser('en-US');
    region.mockResolvedValue({ region: 'DE' });
    expect(await deviceRegion()).toBe('DE');
    region.mockResolvedValue({});
    expect(await deviceRegion()).toBeUndefined();
  });

  it('is unknown when the phone cannot tell, and logs why', async () => {
    native.on = true;
    const failure = new Error('nope');
    region.mockRejectedValue(failure);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await deviceRegion()).toBeUndefined();
    expect(error).toHaveBeenCalledWith(expect.any(String), failure);
  });

  it.each([
    ['en-IE', 'IE'],
    ['de-AT', 'AT'],
    ['hu', undefined],
    ['de', undefined],
  ])('is the region of the browser language %s, when it names one', async (language, expected) => {
    browser(language);
    expect(await deviceRegion()).toBe(expected);
    expect(region).not.toHaveBeenCalled();
  });
});

describe('readRegion', () => {
  it('gives the region that has arrived, and never waits for it', async () => {
    native.on = true;
    let arrive: (r: { region: string }) => void = () => undefined;
    region.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const arrived = readRegion();
    expect(arrived()).toBeUndefined();
    arrive({ region: 'DE' });
    await vi.waitFor(() => expect(arrived()).toBe('DE'));
    // Once, and without the region
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      'The region of this device came too late for this launch',
    );
  });

  it.each([{ region: 'DE' }, {}])('logs nothing when it came in time: %o', async (answer) => {
    native.on = true;
    region.mockResolvedValue(answer);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const arrived = readRegion();
    await new Promise((resolve) => setTimeout(resolve));
    expect(arrived()).toBe(answer.region);
    expect(warn).not.toHaveBeenCalled();
  });
});
