import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'org.openrun.app',
  appName: 'openRun',
  webDir: 'dist',
  // Swift tools 6.0 is the first that knows .iOS(.v18), which WorkoutKit's scheduling needs.
  experimental: { ios: { spm: { swiftToolsVersion: '6.0' } } },
};

export default config;
