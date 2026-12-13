const registered = vi.hoisted(() => [] as string[]);
vi.mock('@capacitor/core', () => ({
  registerPlugin: (name: string) => {
    registered.push(name);
    return {};
  },
}));

it('registers RunImport next to WatchScheduler', async () => {
  const { WatchScheduler, RunImport } = await import('./index');
  expect(WatchScheduler).toBeDefined();
  expect(RunImport).toBeDefined();
  expect(registered).toEqual(['WatchScheduler', 'RunImport']);
});
