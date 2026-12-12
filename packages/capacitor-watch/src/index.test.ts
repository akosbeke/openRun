const registered = vi.hoisted(() => [] as string[]);
vi.mock('@capacitor/core', () => ({
  registerPlugin: (name: string) => {
    registered.push(name);
    return {};
  },
}));

it('registers the native plugin under the name WatchScheduler', async () => {
  const { WatchScheduler } = await import('./index');
  expect(WatchScheduler).toBeDefined();
  expect(registered).toEqual(['WatchScheduler']);
});
