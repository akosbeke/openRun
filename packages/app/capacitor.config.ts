import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'run.plansays.app',
  appName: 'Plan Says Run',
  webDir: 'dist',
  // Capacitor logs what plugins answer, the server key and Health data included
  loggingBehavior: 'none',
  // Swift tools 6.0 is the first that knows .iOS(.v18), which WorkoutKit's scheduling needs.
  experimental: { ios: { spm: { swiftToolsVersion: '6.0' } } },
  // RunImportPlugin owns the notification delegate; Capacitor's own router would replace it.
  ios: { handleApplicationNotifications: false },
};

export default config;
